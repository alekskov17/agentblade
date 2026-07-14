const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { SSEClientTransport } = require("@modelcontextprotocol/sdk/client/sse.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");
const fs = require("fs");
const path = require("path");

const ALLOWED_TRANSPORTS = new Set(["stdio", "streamable_http", "sse"]);

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeStringMap(value) {
  if (!isRecord(value)) {
    return undefined;
  }

  const entries = Object.entries(value)
    .filter(([key, entryValue]) => key.trim() && typeof entryValue === "string")
    .map(([key, entryValue]) => [key.trim(), String(entryValue).trim()])
    .filter(([key, entryValue]) => key && entryValue);

  return entries.length ? Object.fromEntries(entries) : undefined;
}

function normalizeStringArray(value) {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const items = value
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);

  return items.length ? items : undefined;
}

function normalizePositiveInteger(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.min(Math.trunc(value), 120000);
  }

  if (typeof value === "string" && value.trim()) {
    const parsed = Number.parseInt(value.trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(parsed, 120000);
    }
  }

  return fallback;
}

function normalizeProjectMcpServers(input) {
  if (!Array.isArray(input)) {
    return [];
  }

  const names = new Set();

  return input.flatMap((rawItem) => {
    if (!isRecord(rawItem)) {
      return [];
    }

    const name = String(rawItem.name || "").trim();
    const transport = String(rawItem.transport || "").trim();
    const enabled = rawItem.enabled !== false;
    const allowWriteTools = rawItem.allowWriteTools === true;
    const timeoutMs = normalizePositiveInteger(rawItem.timeoutMs, 10000);
    const command = typeof rawItem.command === "string" ? rawItem.command.trim() : "";
    const cwd = typeof rawItem.cwd === "string" ? rawItem.cwd.trim() : "";
    const url = typeof rawItem.url === "string" ? rawItem.url.trim() : "";
    const args = normalizeStringArray(rawItem.args);
    const headers = normalizeStringMap(rawItem.headers);
    const env = normalizeStringMap(rawItem.env);

    if (!name || names.has(name.toLowerCase()) || !ALLOWED_TRANSPORTS.has(transport)) {
      return [];
    }

    if (transport === "stdio" && !command) {
      return [];
    }

    if ((transport === "streamable_http" || transport === "sse") && !url) {
      return [];
    }

    names.add(name.toLowerCase());

    return [{
      name,
      transport,
      enabled,
      allowWriteTools,
      timeoutMs,
      ...(command ? { command } : {}),
      ...(args ? { args } : {}),
      ...(cwd ? { cwd } : {}),
      ...(url ? { url } : {}),
      ...(headers ? { headers } : {}),
      ...(env ? { env } : {}),
    }];
  });
}

function resolveFilesystemServerPath(server, project) {
  if (server.transport !== "stdio" || !server.name.toLowerCase().includes("filesystem")) {
    return server;
  }
  const workspaceRoot = process.env.WORKSPACE_ROOT || "/workspaces";
  const slug = String(project?.slug || "").trim();
  if (!slug) {
    console.warn("[mcp-runtime] resolveFilesystemServerPath: project.slug is empty, keeping original args:", server.args);
    return server;
  }
  const workspacePath = `${workspaceRoot}/${slug}`;
  try {
    fs.mkdirSync(workspacePath, { recursive: true });
  } catch (error) {
    console.warn(`[mcp-runtime] failed to ensure workspace path ${workspacePath}: ${error.message}`);
  }
  // Resolve relative command to absolute so it works when cwd is changed to workspacePath.
  // mcp-server-filesystem resolves relative file paths via process.cwd(), so cwd must equal
  // the allowed directory — otherwise "file.txt" resolves to the worker dir, not the workspace.
  const workerDir = process.cwd();
  let command = server.command && !server.command.startsWith("/")
    ? path.resolve(workerDir, server.command)
    : server.command;
  const bundledCommand = path.resolve(workerDir, "node_modules/.bin/mcp-server-filesystem");
  if ((!command || !fs.existsSync(command)) && fs.existsSync(bundledCommand)) {
    command = bundledCommand;
  }
  console.log(`[mcp-runtime] filesystem MCP: cwd=${workspacePath} cmd=${command}`);
  return { ...server, command, args: [workspacePath], cwd: workspacePath };
}

function getProjectMcpServers(project) {
  const preferences = project?.projectMemory?.preferencesJson || {};
  return normalizeProjectMcpServers(preferences.mcpServers)
    .filter((server) => server.enabled)
    .map((server) => resolveFilesystemServerPath(server, project));
}

function getSystemMcpServers() {
  const apiBaseUrl = process.env.API_BASE_URL || "http://api:4000/api";
  return [
    {
      name: "system-scheduled-jobs",
      transport: "streamable_http",
      url: `${apiBaseUrl}/mcp/system/scheduled-jobs`,
      enabled: true,
      allowWriteTools: true,
      timeoutMs: 15000,
    },
    {
      name: "system-summary",
      transport: "streamable_http",
      url: `${apiBaseUrl}/mcp/system/summary`,
      enabled: true,
      allowWriteTools: true,
      timeoutMs: 60000,
    },
    {
      name: "system-rag",
      transport: "streamable_http",
      url: `${apiBaseUrl}/mcp/system/rag`,
      enabled: true,
      allowWriteTools: false,
      timeoutMs: 30000,
    },
    {
      name: "system-browser",
      transport: "streamable_http",
      url: `${process.env.BROWSER_MCP_URL || "http://browser-mcp:4020"}/mcp`,
      enabled: true,
      allowWriteTools: false,
      timeoutMs: 45000,
    },
  ];
}

function getAllMcpServers(project) {
  const system = getSystemMcpServers();
  const systemNames = new Set(system.map((s) => s.name.toLowerCase()));
  const projectOnly = getProjectMcpServers(project).filter((s) => !systemNames.has(s.name.toLowerCase()));
  return [...system, ...projectOnly];
}

function describeServerTarget(server) {
  if (server.transport === "stdio") {
    return [server.command, ...(server.args || [])].filter(Boolean).join(" ");
  }

  return server.url || "";
}

function createTransport(server) {
  if (server.transport === "stdio") {
    return new StdioClientTransport({
      command: server.command,
      ...(server.args ? { args: server.args } : {}),
      ...(server.cwd ? { cwd: server.cwd } : {}),
      ...(server.env ? { env: server.env } : {}),
      stderr: "pipe",
    });
  }

  if (server.transport === "sse") {
    return new SSEClientTransport(new URL(server.url), {
      requestInit: server.headers ? { headers: server.headers } : undefined,
    });
  }

  return new StreamableHTTPClientTransport(new URL(server.url), {
    requestInit: server.headers ? { headers: server.headers } : undefined,
  });
}

async function withTimeout(promise, timeoutMs, errorText) {
  return await Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(errorText)), timeoutMs);
    }),
  ]);
}

async function withMcpClient(server, action) {
  const transport = createTransport(server);
  const client = new Client({
    name: "agent-worker",
    version: "0.1.0",
  });

  try {
    await withTimeout(client.connect(transport), server.timeoutMs, `MCP connect timed out for ${server.name}`);
    return await action(client);
  } finally {
    await transport.close().catch(() => undefined);
  }
}

function summarizeInputSchema(inputSchema) {
  if (!isRecord(inputSchema)) {
    return {};
  }

  const properties = isRecord(inputSchema.properties) ? inputSchema.properties : {};
  const required = Array.isArray(inputSchema.required)
    ? inputSchema.required.filter((item) => typeof item === "string")
    : [];

  // Keep full property details (type, const, description, oneOf, enum, required) so the model
  // knows exactly what values are accepted for each field.
  const fullProperties = {};
  for (const [key, prop] of Object.entries(properties).slice(0, 16)) {
    if (!isRecord(prop)) continue;
    const entry = {};
    if (prop.type) entry.type = prop.type;
    if (prop.const !== undefined) entry.const = prop.const;
    if (prop.enum) entry.enum = prop.enum;
    if (prop.description) entry.description = String(prop.description).slice(0, 200);
    if (Array.isArray(prop.oneOf)) entry.oneOf = prop.oneOf;
    if (isRecord(prop.properties)) {
      entry.properties = {};
      for (const [k2, p2] of Object.entries(prop.properties).slice(0, 12)) {
        if (!isRecord(p2)) continue;
        const e2 = {};
        if (p2.type) e2.type = p2.type;
        if (p2.const !== undefined) e2.const = p2.const;
        if (p2.enum) e2.enum = p2.enum;
        if (p2.description) e2.description = String(p2.description).slice(0, 160);
        entry.properties[k2] = e2;
      }
      if (Array.isArray(prop.required)) entry.required = prop.required;
    }
    fullProperties[key] = entry;
  }

  return {
    type: typeof inputSchema.type === "string" ? inputSchema.type : "object",
    properties: fullProperties,
    required,
  };
}

async function listToolsForProject(project) {
  const servers = getAllMcpServers(project);
  const tools = [];

  for (const server of servers) {
    try {
      const result = await withMcpClient(server, async (client) => {
        return await withTimeout(client.listTools(), server.timeoutMs, `MCP listTools timed out for ${server.name}`);
      });

      for (const tool of result.tools || []) {
        const readOnlyHint = tool?.annotations?.readOnlyHint !== false;
        const destructiveHint = tool?.annotations?.destructiveHint === true;
        const idempotentHint = tool?.annotations?.idempotentHint === true;
        tools.push({
          serverName: server.name,
          serverTarget: describeServerTarget(server),
          allowWriteTools: server.allowWriteTools,
          toolName: tool.name,
          description: tool.description || "",
          annotations: {
            readOnlyHint,
            destructiveHint,
            idempotentHint,
          },
          inputSchema: isRecord(tool.inputSchema) ? tool.inputSchema : { type: "object", properties: {} },
          inputSchemaSummary: summarizeInputSchema(tool.inputSchema),
        });
      }
    } catch (error) {
      tools.push({
        serverName: server.name,
        serverTarget: describeServerTarget(server),
        allowWriteTools: server.allowWriteTools,
        toolName: "__connection_error__",
        description: error.message,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: false,
        },
        inputSchemaSummary: {},
      });
    }
  }

  return tools;
}

function summarizeToolResult(result) {
  const blocks = [];

  if (result && typeof result.isError === "boolean") {
    blocks.push(`isError: ${result.isError ? "true" : "false"}`);
  }

  if (Array.isArray(result?.content) && result.content.length) {
    const contentLines = result.content.map((item) => {
      if (item.type === "text") {
        return item.text;
      }
      if (item.type === "resource" && item.resource?.uri) {
        return `resource:${item.resource.uri}`;
      }
      if (item.type === "image") {
        return `[image:${item.mimeType || "unknown"}]`;
      }
      if (item.type === "audio") {
        return `[audio:${item.mimeType || "unknown"}]`;
      }
      return JSON.stringify(item);
    });
    blocks.push(`content:\n${contentLines.join("\n")}`);
  }

  if (result?.structuredContent !== undefined) {
    blocks.push(`structuredContent:\n${JSON.stringify(result.structuredContent, null, 2)}`);
  }

  if (result?._meta) {
    blocks.push(`meta:\n${JSON.stringify(result._meta, null, 2)}`);
  }

  // Keep the full MCP payload for the model. Truncating here causes the agent
  // to lose critical JSON fields between loop iterations and make bad decisions.
  return String(blocks.join("\n\n") || "No MCP tool output returned.");
}

function injectRuntimeContextArgs(serverName, toolName, args, context) {
  const normalizedArgs = isRecord(args) ? { ...args } : {};
  const runtime = isRecord(context) ? context : {};

  if (serverName === "system-rag" && toolName === "rag_search") {
    if (typeof runtime.runId === "string" && runtime.runId.trim()) {
      normalizedArgs.runId = runtime.runId.trim();
    }
    if (typeof runtime.branchId === "string" && runtime.branchId.trim()) {
      normalizedArgs.branchId = runtime.branchId.trim();
    }
    if (typeof runtime.chatId === "string" && runtime.chatId.trim()) {
      normalizedArgs.chatId = runtime.chatId.trim();
    }
  }

  return normalizedArgs;
}

async function callToolForProject(project, serverName, toolName, args, context) {
  const server = getAllMcpServers(project).find((item) => item.name === serverName);
  if (!server) {
    throw new Error(`Configured MCP server not found: ${serverName}`);
  }

  const toolArgs = injectRuntimeContextArgs(serverName, toolName, args, context);

  return await withMcpClient(server, async (client) => {
    const toolsResult = await withTimeout(
      client.listTools(),
      server.timeoutMs,
      `MCP listTools timed out for ${server.name}`
    );
    const toolDefinition = (toolsResult.tools || []).find((item) => item.name === toolName);
    if (!toolDefinition) {
      throw new Error(`MCP tool not found: ${server.name}/${toolName}`);
    }
    if (toolDefinition.annotations?.readOnlyHint === false && !server.allowWriteTools) {
      throw new Error(`Write-capable MCP tool is blocked by policy: ${server.name}/${toolName}`);
    }

    // Long-running tools (Docker image pulls, stack deploys) need extra time.
    const LONG_RUNNING_TOOLS = new Set([
      'deploy_compose', 'deploy_stack', 'deploy_portainer_template', 'pull_image', 'update_service_image',
    ]);
    const effectiveTimeout = LONG_RUNNING_TOOLS.has(toolName)
      ? Math.max(server.timeoutMs, 300_000)
      : server.timeoutMs;

    const result = await withTimeout(
      client.callTool({
        name: toolName,
        arguments: toolArgs,
      }),
      effectiveTimeout,
      `MCP callTool timed out for ${server.name}/${toolName}`
    );

    return {
      serverName: server.name,
      serverTarget: describeServerTarget(server),
      toolName,
      args: toolArgs,
      annotations: toolDefinition.annotations || {},
      result,
      resultSummary: summarizeToolResult(result),
    };
  });
}

module.exports = {
  callToolForProject,
  getAllMcpServers,
  getProjectMcpServers,
  getSystemMcpServers,
  listToolsForProject,
};
