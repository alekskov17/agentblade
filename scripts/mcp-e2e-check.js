const apiBaseUrl = process.env.API_BASE_URL || "http://localhost:4000/api";
const targetProjectId = process.argv[2] || "c4cbc641-766f-4eb5-9be0-fbf1a65e98ed";

async function request(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${options.method || "GET"} ${path} failed with ${response.status}: ${text}`);
  }

  return text ? JSON.parse(text) : {};
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const mcpServers = [
    {
      name: "filesystem",
      transport: "stdio",
      command: "./node_modules/.bin/mcp-server-filesystem",
      args: ["/app"],
      enabled: true,
      allowWriteTools: false,
      timeoutMs: 15000,
    },
  ];

  console.log(`Using project: ${targetProjectId}`);

  await request(`/projects/${targetProjectId}/settings`, {
    method: "PATCH",
    body: JSON.stringify({
      mcpServersJsonText: JSON.stringify(mcpServers),
    }),
  });
  console.log("Project settings updated with filesystem MCP.");

  const listed = await request(`/projects/${targetProjectId}/mcp/servers`);
  console.log("Configured MCP servers:", JSON.stringify(listed.items, null, 2));

  const tested = await request(`/projects/${targetProjectId}/mcp/servers/filesystem/test`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  console.log("MCP test result:", JSON.stringify(tested, null, 2));

  const catalog = await request(`/projects/${targetProjectId}/mcp/servers/filesystem/catalog`);
  console.log("Catalog tool sample:", JSON.stringify((catalog.tools || []).slice(0, 5), null, 2));

  const chat = await request("/chats", {
    method: "POST",
    body: JSON.stringify({
      projectId: targetProjectId,
      title: `MCP E2E ${new Date().toISOString()}`,
    }),
  });
  console.log(`Chat created: ${chat.id}`);

  const branch = await request("/branches", {
    method: "POST",
    body: JSON.stringify({
      chatId: chat.id,
      title: "Main",
    }),
  });
  console.log(`Branch created: ${branch.id}`);

  await request("/messages", {
    method: "POST",
    body: JSON.stringify({
      branchId: branch.id,
      role: "user",
      contentText: "Используй MCP filesystem tool, чтобы прочитать package.json в текущем рабочем каталоге воркера, и кратко перечисли зависимости проекта. Если MCP недоступен, явно скажи об этом.",
    }),
  });
  console.log("User message created.");

  const run = await request("/runs", {
    method: "POST",
    body: JSON.stringify({
      projectId: targetProjectId,
      chatId: chat.id,
      branchId: branch.id,
    }),
  });
  console.log(`Run created: ${run.id}`);

  let finalRun = null;
  for (let i = 0; i < 90; i += 1) {
    const current = await request(`/runs/${run.id}`);
    finalRun = current;
    console.log(`Run poll ${i + 1}: status=${current.status} workerPhase=${current.workerPhase}`);
    if (["completed", "failed", "paused"].includes(current.status)) {
      break;
    }
    await sleep(2000);
  }

  const messages = await request(`/messages?branchId=${branch.id}`);
  const lastAssistant = [...(messages.items || [])]
    .reverse()
    .find((item) => item.role === "assistant");

  console.log("\nFinal run:");
  console.log(JSON.stringify(finalRun, null, 2));
  console.log("\nLast assistant message:");
  console.log(lastAssistant ? lastAssistant.contentText : "No assistant message found.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
