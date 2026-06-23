const path = require("path");
const { callToolForProject, listToolsForProject } = require("../mcp-runtime");

async function main() {
  const workspaceRoot = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.resolve(__dirname, "..", "..");
  const readPath = process.argv[3]
    ? path.resolve(process.argv[3])
    : path.join(workspaceRoot, "README.md");

  const project = {
    projectMemory: {
      preferencesJson: {
        mcpServers: [
          {
            name: "filesystem",
            transport: "stdio",
            command: "./node_modules/.bin/mcp-server-filesystem",
            args: [workspaceRoot],
            enabled: true,
            allowWriteTools: false,
            timeoutMs: 15000,
          },
        ],
      },
    },
  };

  const tools = await listToolsForProject(project);
  const visibleTools = tools
    .filter((tool) => tool.toolName !== "__connection_error__")
    .filter((tool) => tool.allowWriteTools || tool.annotations?.readOnlyHint !== false)
    .map((tool) => tool.toolName);

  console.log("visible_tools=", visibleTools.join(","));

  const result = await callToolForProject(project, "filesystem", "read_text_file", {
    path: readPath,
    head: 20,
  });

  console.log("\nread_text_file summary:\n");
  console.log(result.resultSummary);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
