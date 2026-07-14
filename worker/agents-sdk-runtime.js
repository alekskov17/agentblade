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
const OpenAI = require("openai");
const { internalApiHeaders } = require("./internal-api");

const {
  getAllMcpServers,
  listToolsForProject,
} = require("./mcp-runtime");
const {
  isOpenAICompatibleProvider,
  resolveProjectLlmSettings,
} = require("./llm-provider");

const API_BASE_URL = process.env.API_BASE_URL || "http://api:4000/api";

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

function hasRagTool(toolCatalog = []) {
  return (Array.isArray(toolCatalog) ? toolCatalog : []).some((item) =>
    cleanSingleLine(item?.serverName || "", 120) === "system-rag"
    && cleanSingleLine(item?.toolName || "", 120) === "rag_search"
  );
}

function looksLikeExplicitWebRequest(text) {
  const value = cleanSingleLine(text || "", 1200).toLowerCase();
  if (!value) {
    return false;
  }

  return (
    /https?:\/\//i.test(value)
    || /\b(url|website|site|web)\b/i.test(value)
    || /\bинтернет\b/i.test(value)
    || /\bв интернете\b/i.test(value)
    || /\bна сайте\b/i.test(value)
  );
}

function looksLikeRagFirstIntent(text) {
  const value = cleanSingleLine(text || "", 1200).toLowerCase();
  if (!value) {
    return false;
  }

  return (
    /\b(найди|найти|посмотри|смотри|проверь|проверить|поищи|поиск|search|find|look|check|inspect|show)\b/i.test(value)
    || /\b(где|что в файле|что в проекте|по проекту|по коду|в коде|в проекте|в документации)\b/i.test(value)
  );
}

function shouldForceRagFirst(preparation) {
  const latestUserMessage = preparation?.messages?.latestUserMessage || "";
  const alwaysUseForChat = preparation?.ragSearch?.alwaysUseForChat === true;
  if (!hasRagTool(preparation?.toolCatalog || [])) {
    return false;
  }

  if (alwaysUseForChat) {
    return true;
  }

  if (!looksLikeRagFirstIntent(latestUserMessage)) {
    return false;
  }

  return !looksLikeExplicitWebRequest(latestUserMessage);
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

function hasToolCall(toolNames = [], expectedName) {
  const expected = cleanSingleLine(expectedName || "", 160);
  if (!expected) {
    return false;
  }

  return uniqueStrings(toolNames, 160).some((name) => cleanSingleLine(name, 160) === expected);
}

function trimJsonValue(value, depth = 0) {
  if (depth > 3) {
    return "[truncated]";
  }

  if (Array.isArray(value)) {
    return value.slice(0, 8).map((item) => trimJsonValue(item, depth + 1));
  }

  if (typeof value === "string") {
    return value.slice(0, 1000);
  }

  if (typeof value === "number" || typeof value === "boolean" || value == null) {
    return value;
  }

  if (!isRecord(value)) {
    return String(value).slice(0, 1000);
  }

  const entries = Object.entries(value).slice(0, 16).map(([key, entryValue]) => [
    key,
    trimJsonValue(entryValue, depth + 1),
  ]);
  return Object.fromEntries(entries);
}

function logPrompt(ctx, payload) {
  if (!ctx?.projectId) {
    return;
  }

  fetch(`${API_BASE_URL}/prompt-logs`, {
    method: "POST",
    headers: internalApiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      projectId: ctx.projectId,
      runId: ctx.runId || undefined,
      branchId: ctx.branchId || undefined,
      chatId: ctx.chatId || undefined,
      step: ctx.step || "agents_sdk_execution",
      model: payload.model || "unknown",
      systemPrompt: payload.systemPrompt || undefined,
      messagesJson: Array.isArray(payload.messagesJson) ? payload.messagesJson : [],
      response: payload.response || undefined,
      inputTokens: payload.inputTokens,
      outputTokens: payload.outputTokens,
      durationMs: payload.durationMs,
    }),
  }).catch(() => {});
}

function getProjectRagSettings(project) {
  const preferences = isRecord(project?.projectMemory?.preferencesJson)
    ? project.projectMemory.preferencesJson
    : {};
  const ragSearch = isRecord(preferences.ragSearch) ? preferences.ragSearch : {};
  const postProcessingEnabled = ragSearch.postProcessingEnabled !== false;

  return {
    postProcessingEnabled,
    alwaysUseForChat: ragSearch.alwaysUseForChat === true,
    similarityThresholdEnabled:
      typeof ragSearch.similarityThresholdEnabled === "boolean"
        ? ragSearch.similarityThresholdEnabled
        : postProcessingEnabled,
    heuristicEnabled:
      typeof ragSearch.heuristicEnabled === "boolean"
        ? ragSearch.heuristicEnabled
        : postProcessingEnabled,
    rerankerEnabled:
      typeof ragSearch.rerankerEnabled === "boolean"
        ? ragSearch.rerankerEnabled
        : false,
    topKBefore: Number.isFinite(Number(ragSearch.topKBefore)) ? Number(ragSearch.topKBefore) : null,
    topKAfter: Number.isFinite(Number(ragSearch.topKAfter)) ? Number(ragSearch.topKAfter) : null,
    similarityThreshold: Number.isFinite(Number(ragSearch.similarityThreshold))
      ? Number(ragSearch.similarityThreshold)
      : null,
    rerankerTopN: Number.isFinite(Number(ragSearch.rerankerTopN))
      ? Number(ragSearch.rerankerTopN)
      : null,
    rerankerMinScore: Number.isFinite(Number(ragSearch.rerankerMinScore))
      ? Number(ragSearch.rerankerMinScore)
      : null,
  };
}

function extractApiSettings(project) {
  return resolveProjectLlmSettings(project);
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

function buildLaneInstructions(preparation) {
  const lane = preparation?.lane || "";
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
      "Use external search only when project knowledge is insufficient.",
      "For the final answer, ALWAYS return exactly these sections in Russian: 'Ответ:', 'Источники:', 'Цитаты:'.",
      "Every project-knowledge answer must include sources with source + section + chunk_id, and quotes taken from retrieved chunks.",
      "If the retrieved RAG relevance is insufficient or there are no valid sources/quotes, you MUST answer: 'Не знаю. Уточните запрос.'"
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

  if (shouldForceRagFirst(preparation)) {
    common.push(
      "For this request, RAG search is mandatory as the first lookup step.",
      "Before any further analysis, filesystem inspection, or other searches, call system-rag/rag_search.",
      "Use the user's request as the basis for the rag_search query and inspect the results first.",
      "If RAG results are relevant, ground the answer or next tool calls in them.",
      "Only if RAG is insufficient may you continue with filesystem tools, other MCP tools, or web access."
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

function buildRetryInput(messages, reason) {
  const base = buildAgentInput(messages);
  const retryReason = cleanSingleLine(reason || "", 300);
  return [
    base,
    "",
    "SYSTEM VALIDATION:",
    retryReason || "The previous attempt was invalid.",
    "Retry the task.",
    "You must call server=system-rag tool=rag_search before producing the final answer.",
    "If rag_search returns weak or irrelevant matches, say that the search returned low-quality results and show the best matches briefly.",
    "The final answer must contain exactly these sections: 'Ответ:', 'Источники:', 'Цитаты:'.",
    "If there are no valid sources or quotes, answer: 'Не знаю. Уточните запрос.'",
  ].join("\n");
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

function summarizeSdkToolItems(items = []) {
  return (Array.isArray(items) ? items : []).slice(0, 12).map((item) => {
    const raw = isRecord(item?.rawItem) ? item.rawItem : {};
    const structuredContent = raw.structuredContent !== undefined
      ? raw.structuredContent
      : item?.structuredContent;

    return {
      type: cleanSingleLine(item?.type || raw?.type || "", 80),
      name: cleanSingleLine(
        item?.name
        || item?.toolName
        || raw?.name
        || raw?.tool_name
        || raw?.toolName
        || "",
        160,
      ),
      arguments: trimJsonValue(
        item?.arguments
        || raw?.arguments
        || raw?.args
        || raw?.input
        || {},
      ),
      structuredContent: trimJsonValue(structuredContent),
      contentPreview: cleanSingleLine(
        Array.isArray(raw?.content)
          ? raw.content.map((entry) => entry?.text || "").join("\n")
          : item?.text || raw?.text || raw?.output_text || "",
        500,
      ),
    };
  });
}

function logAgentsSdkExecution(ctx, project, preparation, result, itemsSummary, toolItems) {
  const latestUserMessage = preparation?.messages?.latestUserMessage || "";
  const ragSettings = getProjectRagSettings(project);
  const responseText = JSON.stringify({
    lane: result?.lane || preparation?.lane || "general",
    status: result?.status || "unknown",
    latestUserMessage,
    ragSearch: ragSettings,
    usedSources: result?.usedSources || [],
    usedTools: result?.usedTools || [],
    itemTypes: itemsSummary?.itemTypes || [],
    itemCount: itemsSummary?.itemCount || 0,
    toolItems,
    finalText: String(result?.finalText || "").slice(0, 4000),
    rawSdkResult: trimJsonValue(result?.rawSdkResult || {}),
  });

  logPrompt({
    projectId: project?.id || "",
    runId: ctx?.runId || "",
    branchId: ctx?.branchId || "",
    chatId: ctx?.chatId || "",
    step: "agents_sdk_execution",
  }, {
    model: ctx?.model || project?.defaultModel || "unknown",
    systemPrompt: "Agents SDK execution audit log",
    messagesJson: [
      {
        role: "system",
        lane: result?.lane || preparation?.lane || "general",
        latestUserMessage,
        ragSearch: ragSettings,
        usedSources: result?.usedSources || [],
        usedTools: result?.usedTools || [],
        itemTypes: itemsSummary?.itemTypes || [],
        itemCount: itemsSummary?.itemCount || 0,
        toolItems,
      },
    ],
    response: responseText,
  });
}

function extractArtifactPaths(text) {
  const matches = String(text || "").match(/`([^`\n]+)`/g) || [];
  return uniqueStrings(matches.map((item) => item.replace(/`/g, "")).filter((item) =>
    /[/.]/.test(item) || /\.(md|txt|json|js|ts|tsx|jsx|html|css|yml|yaml)$/i.test(item)
  ));
}

function extractRagStructuredPayload(items = []) {
  for (const item of Array.isArray(items) ? items : []) {
    const raw = isRecord(item?.rawItem) ? item.rawItem : {};
    const toolName = cleanSingleLine(
      item?.name
      || item?.toolName
      || raw?.name
      || raw?.tool_name
      || raw?.toolName
      || "",
      160,
    );
    if (toolName !== "system-rag__rag_search") {
      continue;
    }

    const structured = raw?.structuredContent !== undefined
      ? raw.structuredContent
      : item?.structuredContent;
    if (isRecord(structured)) {
      return structured;
    }
  }
  return null;
}

function hasRagResponseSections(text) {
  const value = String(text || "");
  return /(^|\n)Ответ:\s*/i.test(value)
    && /(^|\n)Источники:\s*/i.test(value)
    && /(^|\n)Цитаты:\s*/i.test(value);
}

function sanitizeRagAnswerText(text) {
  const value = String(text || "").trim();
  if (!value) {
    return "";
  }

  return value
    .replace(/(^|\n)Источники:[\s\S]*$/i, "")
    .replace(/(^|\n)Цитаты:[\s\S]*$/i, "")
    .replace(/(^|\n)Ответ:\s*/i, "")
    .trim();
}

function normalizeRagSources(payload) {
  const sources = Array.isArray(payload?.sources) ? payload.sources : [];
  if (sources.length > 0) {
    return sources.map((item) => ({
      source: cleanSingleLine(item?.source || "", 400),
      section: cleanSingleLine(item?.section || "", 200),
      chunk_id: cleanSingleLine(item?.chunk_id || "", 120),
    })).filter((item) => item.source || item.section || item.chunk_id);
  }

  const items = Array.isArray(payload?.items) ? payload.items : [];
  return items.map((item) => ({
    source: cleanSingleLine(item?.path || "", 400),
    section: cleanSingleLine(item?.symbolName || `lines ${item?.startLine || "?"}-${item?.endLine || "?"}`, 200),
    chunk_id: cleanSingleLine(item?.id || "", 120),
  })).filter((item) => item.source || item.section || item.chunk_id);
}

function normalizeRagQuotes(payload) {
  const quotes = Array.isArray(payload?.quotes) ? payload.quotes : [];
  if (quotes.length > 0) {
    return quotes.map((item) => ({
      chunk_id: cleanSingleLine(item?.chunk_id || "", 120),
      source: cleanSingleLine(item?.source || "", 400),
      section: cleanSingleLine(item?.section || "", 200),
      quote: cleanSingleLine(item?.quote || "", 320),
    })).filter((item) => item.quote);
  }

  const items = Array.isArray(payload?.items) ? payload.items : [];
  return items.map((item) => ({
    chunk_id: cleanSingleLine(item?.id || "", 120),
    source: cleanSingleLine(item?.path || "", 400),
    section: cleanSingleLine(item?.symbolName || `lines ${item?.startLine || "?"}-${item?.endLine || "?"}`, 200),
    quote: cleanSingleLine(item?.content || "", 320),
  })).filter((item) => item.quote);
}

function buildRagUnknownResponse(query) {
  const normalizedQuery = cleanSingleLine(query || "", 300);
  return [
    "Ответ:",
    normalizedQuery
      ? `Не знаю. Уточните запрос: ${normalizedQuery}.`
      : "Не знаю. Уточните запрос.",
    "",
    "Источники:",
    "- нет релевантных источников",
    "",
    "Цитаты:",
    "- нет релевантных цитат",
  ].join("\n");
}

function formatRagGroundedResponse(answerText, ragPayload, query) {
  const meta = isRecord(ragPayload?.meta) ? ragPayload.meta : {};
  const finalCount = Number(meta.finalCount || 0);
  const sources = normalizeRagSources(ragPayload);
  const quotes = normalizeRagQuotes(ragPayload);

  if (finalCount <= 0 || sources.length === 0 || quotes.length === 0) {
    return buildRagUnknownResponse(query);
  }

  const answerBody = sanitizeRagAnswerText(answerText)
    || "Найденные фрагменты частично отвечают на запрос. Ответ основан только на приведённых ниже источниках и цитатах.";

  const sourcesBlock = sources.map((item) =>
    `- source: \`${item.source || "unknown"}\` | section: ${item.section || "—"} | chunk_id: ${item.chunk_id || "—"}`
  ).join("\n");
  const quotesBlock = quotes.map((item) =>
    `- [${item.chunk_id || "—"}] ${item.quote || ""}`
  ).join("\n");

  return [
    "Ответ:",
    answerBody,
    "",
    "Источники:",
    sourcesBlock || "- нет релевантных источников",
    "",
    "Цитаты:",
    quotesBlock || "- нет релевантных цитат",
  ].join("\n");
}

function enforceProjectKnowledgeResponse(finalText, newItems, query) {
  const ragPayload = extractRagStructuredPayload(newItems);
  if (!ragPayload) {
    const fallback = buildRagUnknownResponse(query);
    return {
      finalText: fallback,
      ragPayload: null,
      valid: hasRagResponseSections(fallback),
    };
  }

  const formatted = formatRagGroundedResponse(finalText, ragPayload, query);
  return {
    finalText: formatted,
    ragPayload,
    valid: hasRagResponseSections(formatted),
  };
}

async function runProjectAgent({ run: workerRun, project, lane, messages }) {
  const preparation = await buildAgentPreparationContext({
    run: workerRun,
    project,
    lane,
    messages,
  });

  const { provider, apiKey, baseUrl, generation } = extractApiSettings(project);
  if (!isOpenAICompatibleProvider(provider)) {
    return buildNotReadyResult({
      lane: preparation.lane,
      usedSources: inferDefaultSourceForLane(preparation.lane),
      blockedReason: `Agents SDK runtime supports openai-compatible providers, got ${provider || "unknown"}.`,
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
    if (provider === "openai") {
      process.env.OPENAI_API_KEY = apiKey;
      setDefaultOpenAIKey(apiKey);
      setTracingExportApiKey(apiKey);
    }

    providerClient = new OpenAIProvider({
      openAIClient: new OpenAI({ apiKey, baseURL: baseUrl }),
      useResponses: true,
      strictFeatureValidation: true,
    });
    // Resolve the concrete model through this provider. Passing only a model
    // name lets the SDK fall back to its global OpenAI provider in some paths.
    const sdkModel = await providerClient.getModel(modelName);

    const agent = new Agent({
      name: `Project ${preparation.lane || "general"} agent`,
      instructions: buildLaneInstructions(preparation),
      model: sdkModel,
      modelSettings: {
        temperature: generation.temperature,
        topP: generation.topP,
        maxTokens: workerRun?.maxTokens || generation.maxTokens,
      },
      mcpServers: mcpManager.active,
      mcpConfig: {
        includeServerInToolNames: true,
        convertSchemasToStrict: false,
      },
    });

    const executeRun = async (inputText) => run(agent, inputText, {
      modelProvider: providerClient,
      maxTurns: 12,
      tracingDisabled: provider !== "openai",
      workflowName: `lane:${preparation.lane || "general"}`,
      traceMetadata: {
        projectId: String(project?.id || ""),
        runId: String(workerRun?.id || ""),
        lane: String(preparation.lane || "general"),
      },
    });

    let result = await executeRun(buildAgentInput(messages));
    let itemsSummary = summarizeNewItems(result?.newItems || []);
    let toolItems = summarizeSdkToolItems(result?.newItems || []);

    const ragSearchRequired = shouldForceRagFirst(preparation);
    const missingRequiredRagSearch = ragSearchRequired
      && !hasToolCall(itemsSummary.toolNames, "system-rag__rag_search");

    if (missingRequiredRagSearch) {
      result = await executeRun(buildRetryInput(
        messages,
        "Previous attempt answered without the mandatory RAG lookup.",
      ));
      itemsSummary = summarizeNewItems(result?.newItems || []);
      toolItems = summarizeSdkToolItems(result?.newItems || []);
    }

    const initialFinalText = String(result?.finalOutput || "").trim();
    const enforcedRagResponse = preparation.lane === "project_knowledge"
      ? enforceProjectKnowledgeResponse(
          initialFinalText,
          result?.newItems || [],
          preparation?.messages?.latestUserMessage || "",
        )
      : null;
    const finalText = enforcedRagResponse?.finalText || initialFinalText;
    const artifactPaths = extractArtifactPaths(finalText);
    const usedSources = uniqueStrings(itemsSummary.toolNames.map((name) => {
      if (name.startsWith("system-rag")) return "rag";
      if (name.startsWith("system-browser")) return "web";
      if (name.startsWith("filesystem")) return "filesystem";
      return "";
    }));

    const sdkResult = {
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
        responseSchemaValid: enforcedRagResponse ? enforcedRagResponse.valid === true : undefined,
        ragStructuredPayloadPresent: enforcedRagResponse ? enforcedRagResponse.ragPayload != null : undefined,
        connectedServerCount: mcpManager.active.length,
        failedServerCount: mcpManager.failed.length,
        preparation,
      },
    };

    logAgentsSdkExecution({
      runId: workerRun?.id || "",
      branchId: workerRun?.branchId || "",
      chatId: workerRun?.chatId || "",
      model: modelName,
    }, project, preparation, sdkResult, itemsSummary, toolItems);

    return sdkResult;
  } catch (error) {
    const failedResult = {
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

    logAgentsSdkExecution({
      runId: workerRun?.id || "",
      branchId: workerRun?.branchId || "",
      chatId: workerRun?.chatId || "",
      model: modelName,
    }, project, preparation, failedResult, { itemTypes: [], toolNames: [], itemCount: 0 }, []);

    return failedResult;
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
