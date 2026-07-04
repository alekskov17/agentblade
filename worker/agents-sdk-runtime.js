const {
  Agent,
  MCPServerSSE,
  MCPServerStdio,
  MCPServerStreamableHttp,
  OpenAIProvider,
  connectMcpServers,
  run,
  setDefaultOpenAIKey,
  setTracingExportApiKey,
} = require("@openai/agents");

const {
  getAllMcpServers,
  listToolsForProject,
} = require("./mcp-runtime");

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanSingleLine(value, maxLength = 180) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function normalizeLane(value) {
  return cleanSingleLine(value || "", 80).toLowerCase();
}

function buildInputMessages(messages = []) {
  return (Array.isArray(messages) ? messages : [])
    .filter((item) => item && (item.role === "user" || item.role === "assistant"))
    .map((item) => ({
      role: item.role,
      contentText: String(item.contentText || item.content || "").trim(),
    }))
    .filter((item) => item.contentText);
}

function summarizeMessages(messages) {
  const normalized = buildInputMessages(messages);
  const latestUserMessage = [...normalized].reverse().find((item) => item.role === "user")?.contentText || "";
  return {
    latestUserMessage: cleanSingleLine(latestUserMessage, 1200),
    recentMessages: normalized.slice(-6),
    messageCount: normalized.length,
  };
}

function summarizeMcpServer(server) {
  if (!server || typeof server !== "object") {
    return null;
  }

  return {
    name: cleanSingleLine(server.name || "", 120),
    transport: cleanSingleLine(server.transport || "", 40),
    allowWriteTools: server.allowWriteTools === true,
    timeoutMs: Number.isFinite(Number(server.timeoutMs)) ? Number(server.timeoutMs) : 0,
    cwd: cleanSingleLine(server.cwd || "", 200),
    url: cleanSingleLine(server.url || "", 240),
    command: cleanSingleLine(server.command || "", 200),
    args: Array.isArray(server.args) ? server.args.map((item) => cleanSingleLine(item, 200)).filter(Boolean) : [],
  };
}

function inferDefaultSourceForLane(lane) {
  const normalizedLane = normalizeLane(lane);
  if (normalizedLane === "project_knowledge") {
    return ["rag"];
  }
  if (normalizedLane === "external_research") {
    return ["web"];
  }
  if (normalizedLane === "file_action") {
    return ["filesystem"];
  }
  return [];
}

function uniqueStrings(values, maxLength = 240) {
  return Array.from(new Set(
    (Array.isArray(values) ? values : [])
      .map((value) => cleanSingleLine(value, maxLength))
      .filter(Boolean),
  ));
}

function extractApiSettings(project) {
  const preferences = project?.projectMemory?.preferencesJson || {};
  const apiSettings = preferences.apiSettings || {};
  return {
    provider: cleanSingleLine(apiSettings.provider || "openai", 40).toLowerCase(),
    apiKey: String(apiSettings.apiKey || "").trim(),
  };
}

function buildNotReadyResult(params = {}) {
  const lane = normalizeLane(params.lane);
  const usedSources = uniqueStrings(params.usedSources && params.usedSources.length
    ? params.usedSources
    : inferDefaultSourceForLane(lane));

  return {
    ok: false,
    status: "not_ready",
    lane,
    finalText: "",
    artifactPaths: uniqueStrings(params.artifactPaths || []),
    usedSources,
    usedTools: uniqueStrings(params.usedTools || []),
    blockedReason: cleanSingleLine(
      params.blockedReason
      || "Agents SDK runtime is not ready for this lane.",
      400,
    ),
    rawSdkResult: isRecord(params.rawSdkResult) ? params.rawSdkResult : {},
  };
}

async function buildAgentPreparationContext({ run, project, lane, messages }) {
  const toolCatalog = await listToolsForProject(project).catch(() => []);
  const allServers = getAllMcpServers(project);

  return {
    lane: normalizeLane(lane),
    run: {
      id: run?.id || "",
      taskId: run?.taskId || "",
      branchId: run?.branchId || "",
      chatId: run?.chatId || "",
      model: run?.model || "",
    },
    project: {
      id: project?.id || "",
      slug: project?.slug || "",
      defaultModel: project?.defaultModel || "",
    },
    messages: summarizeMessages(messages),
    mcpServers: allServers.map(summarizeMcpServer).filter(Boolean),
    toolCatalog: (Array.isArray(toolCatalog) ? toolCatalog : [])
      .filter((item) => item && item.toolName !== "__connection_error__")
      .map((item) => ({
        serverName: cleanSingleLine(item.serverName || "", 120),
        toolName: cleanSingleLine(item.toolName || "", 120),
        allowWriteTools: item.allowWriteTools === true,
        description: cleanSingleLine(item.description || "", 240),
      })),
  };
}

function createSdkMcpServer(server) {
  const common = {
    name: cleanSingleLine(server.name || "", 120) || undefined,
    cacheToolsList: true,
    timeout: Number.isFinite(Number(server.timeoutMs)) ? Number(server.timeoutMs) : 10000,
    useStructuredContent: true,
  };

  if (server.transport === "stdio") {
    return new MCPServerStdio({
      ...common,
      command: server.command,
      args: Array.isArray(server.args) ? server.args : [],
      ...(server.cwd ? { cwd: server.cwd } : {}),
      ...(server.env && typeof server.env === "object" ? { env: server.env } : {}),
    });
  }

  if (server.transport === "streamable_http") {
    return new MCPServerStreamableHttp({
      ...common,
      url: server.url,
      ...(server.headers && typeof server.headers === "object"
        ? { requestInit: { headers: server.headers } }
        : {}),
    });
  }

  if (server.transport === "sse") {
    return new MCPServerSSE({
      ...common,
      url: server.url,
      ...(server.headers && typeof server.headers === "object"
        ? { requestInit: { headers: server.headers } }
        : {}),
    });
  }

  throw new Error(`Unsupported MCP transport for Agents SDK: ${server.transport}`);
}

function buildLaneInstructions(lane) {
  const normalizedLane = normalizeLane(lane);
  const common = [
    "You are the execution runtime for a project assistant.",
    "Respond in Russian.",
    "Use available MCP tools when the task requires project data, external data, or filesystem changes.",
    "Do not claim a file was written unless the filesystem tool actually executed successfully.",
    "If information is missing, ask one short clarification question.",
  ];

  if (normalizedLane === "project_knowledge") {
    common.push(
      "This lane is project_knowledge.",
      "Prefer RAG or project knowledge tools first.",
      "Use external search only when project knowledge is insufficient."
    );
  } else if (normalizedLane === "external_research") {
    common.push(
      "This lane is external_research.",
      "Prefer external/public/current information sources first."
    );
  } else if (normalizedLane === "file_action") {
    common.push(
      "This lane is file_action.",
      "If the request asks to create, update, or save a file, use filesystem tools directly.",
      "In the final response, include the file path."
    );
  } else {
    common.push(
      "This lane is general.",
      "Use the most direct execution path and keep the answer practical."
    );
  }

  return common.join("\n");
}

function buildAgentInput(messages) {
  const summary = summarizeMessages(messages);
  if (!summary.recentMessages.length) {
    return "Выполни задачу пользователя.";
  }

  return summary.recentMessages.map((item) =>
    `${item.role === "assistant" ? "assistant" : "user"}: ${item.contentText}`
  ).join("\n\n");
}

function summarizeNewItems(items = []) {
  const list = Array.isArray(items) ? items : [];
  const itemTypes = uniqueStrings(list.map((item) => item?.type || item?.rawItem?.type || ""));
  const toolNames = uniqueStrings(list.flatMap((item) => {
    const candidates = [
      item?.name,
      item?.toolName,
      item?.rawItem?.name,
      item?.rawItem?.tool_name,
      item?.rawItem?.toolName,
    ];
    return candidates.filter(Boolean);
  }));

  return {
    itemTypes,
    toolNames,
    itemCount: list.length,
  };
}

function extractArtifactPaths(text) {
  const matches = String(text || "").match(/`([^`\n]+)`/g) || [];
  return uniqueStrings(matches.map((item) => item.replace(/`/g, "")).filter((item) =>
    /[/.]/.test(item) || /\.(md|txt|json|js|ts|tsx|jsx|html|css|yml|yaml)$/i.test(item)
  ));
}

async function runProjectAgent({ run: workerRun, project, lane, messages }) {
  const preparation = await buildAgentPreparationContext({
    run: workerRun,
    project,
    lane,
    messages,
  });

  const { provider, apiKey } = extractApiSettings(project);
  if (provider !== "openai") {
    return buildNotReadyResult({
      lane: preparation.lane,
      usedSources: inferDefaultSourceForLane(preparation.lane),
      blockedReason: `Agents SDK runtime currently supports only openai provider, got ${provider || "unknown"}.`,
      rawSdkResult: {
        phase: 2,
        runtime: "agents-sdk",
        preparation,
      },
    });
  }

  if (!apiKey) {
    return buildNotReadyResult({
      lane: preparation.lane,
      usedSources: inferDefaultSourceForLane(preparation.lane),
      blockedReason: "Project API key is not configured.",
      rawSdkResult: {
        phase: 2,
        runtime: "agents-sdk",
        preparation,
      },
    });
  }

  const modelName = cleanSingleLine(
    workerRun?.model
    || project?.defaultModel
    || "gpt-4.1-mini",
    120,
  ) || "gpt-4.1-mini";

  const sdkServers = getAllMcpServers(project).map(createSdkMcpServer);
  const mcpManager = await connectMcpServers(sdkServers, {
    connectInParallel: true,
    dropFailed: true,
    strict: false,
  });

  let providerClient = null;
  try {
    process.env.OPENAI_API_KEY = apiKey;
    setDefaultOpenAIKey(apiKey);
    setTracingExportApiKey(apiKey);

    providerClient = new OpenAIProvider({
      apiKey,
      baseURL: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
      useResponses: true,
      strictFeatureValidation: true,
    });

    const agent = new Agent({
      name: `Project ${preparation.lane || "general"} agent`,
      instructions: buildLaneInstructions(preparation.lane),
      model: modelName,
      mcpServers: mcpManager.active,
      mcpConfig: {
        includeServerInToolNames: true,
        convertSchemasToStrict: false,
      },
    });

    const result = await run(agent, buildAgentInput(messages), {
      modelProvider: providerClient,
      maxTurns: 12,
      workflowName: `lane:${preparation.lane || "general"}`,
      traceMetadata: {
        projectId: String(project?.id || ""),
        runId: String(workerRun?.id || ""),
        lane: String(preparation.lane || "general"),
      },
    });

    const finalText = String(result?.finalOutput || "").trim();
    const itemsSummary = summarizeNewItems(result?.newItems || []);
    const artifactPaths = extractArtifactPaths(finalText);
    const usedSources = uniqueStrings([
      ...inferDefaultSourceForLane(preparation.lane),
      ...itemsSummary.toolNames.map((name) => {
        if (name.startsWith("system-rag")) return "rag";
        if (name.startsWith("system-browser")) return "web";
        if (name.startsWith("filesystem")) return "filesystem";
        return "";
      }),
    ]);

    return {
      ok: true,
      status: "completed",
      lane: preparation.lane,
      finalText,
      artifactPaths,
      usedSources,
      usedTools: itemsSummary.toolNames,
      blockedReason: "",
      rawSdkResult: {
        phase: 2,
        runtime: "agents-sdk",
        responseId: result?.lastResponseId || "",
        itemTypes: itemsSummary.itemTypes,
        itemCount: itemsSummary.itemCount,
        connectedServerCount: mcpManager.active.length,
        failedServerCount: mcpManager.failed.length,
        preparation,
      },
    };
  } catch (error) {
    return {
      ok: false,
      status: "failed",
      lane: preparation.lane,
      finalText: "",
      artifactPaths: [],
      usedSources: inferDefaultSourceForLane(preparation.lane),
      usedTools: [],
      blockedReason: cleanSingleLine(error?.message || "Agents SDK execution failed.", 500),
      rawSdkResult: {
        phase: 2,
        runtime: "agents-sdk",
        errorText: cleanSingleLine(error?.message || "Agents SDK execution failed.", 500),
        preparation,
      },
    };
  } finally {
    await mcpManager.close().catch(() => undefined);
    await providerClient?.close?.().catch(() => undefined);
  }
}

module.exports = {
  buildAgentPreparationContext,
  buildInputMessages,
  buildNotReadyResult,
  inferDefaultSourceForLane,
  runProjectAgent,
};
