const AGENTIC_LANES = new Set([
  "project_knowledge",
  "external_research",
  "file_action",
  "general",
]);

const LEGACY_LANES = new Set([
  "deployment",
  "diagnostics",
]);

const ROUTE_TO_LANE = {
  route_project_knowledge: "project_knowledge",
  route_external_research: "external_research",
  route_file_action: "file_action",
  route_deployment: "deployment",
  route_diagnostics: "diagnostics",
  route_general: "general",
  route_clarification: "clarification",
};

const COMPOUND_OPERATION_PATTERNS = {
  external_research: [
    /https?:\/\//i,
    /\bскачай\b/i,
    /\bскачать\b/i,
    /\bdownload\b/i,
    /\bfetch\b/i,
    /\bweb\b/i,
    /\bинтернет\b/i,
    /\bстать[ьяи]\b/i,
    /\burl\b/i,
    /\bссылк/i,
  ],
  project_knowledge: [
    /\brag\b/i,
    /\bиндекс/i,
    /\bindex\b/i,
    /\bknowledge\b/i,
    /\bпоиск по проект/i,
    /\bнайди в проект/i,
    /\bпо базе знаний/i,
  ],
  file_action: [
    /\bсоздай\b/i,
    /\bсоздать\b/i,
    /\bзапиши\b/i,
    /\bсохрани\b/i,
    /\bобнови\b/i,
    /\bизмени\b/i,
    /\bудали\b/i,
    /\bфайл\b/i,
    /\bпапк/i,
    /\.txt\b/i,
    /\.md\b/i,
    /\.json\b/i,
    /\bwrite\b/i,
    /\bfile\b/i,
  ],
  diagnostics: [
    /\bошибк/i,
    /\blog\b/i,
    /\bлоги\b/i,
    /\bпроверь\b/i,
    /\bdebug\b/i,
    /\bпочини\b/i,
    /\bисправ\b/i,
  ],
  deployment: [
    /\bdocker\b/i,
    /\bdeploy\b/i,
    /\bдепло/i,
    /\bcompose\b/i,
    /\bcontainer\b/i,
    /\bportainer\b/i,
    /\bserver\b/i,
  ],
};

function cleanSingleLine(value, maxLength = 180) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function normalizeLane(value) {
  const lane = cleanSingleLine(value || "", 80).toLowerCase();
  if (!lane) {
    return "";
  }

  if (ROUTE_TO_LANE[lane]) {
    return ROUTE_TO_LANE[lane];
  }

  if (lane.startsWith("agent_execute_")) {
    return lane.replace(/^agent_execute_/, "");
  }

  return lane;
}

function getExecutionBackendMode() {
  const value = cleanSingleLine(process.env.AGENT_EXECUTION_BACKEND || "legacy", 40).toLowerCase();
  if (["legacy", "hybrid", "sdk"].includes(value)) {
    return value;
  }
  return "legacy";
}

function isEnvTrue(name) {
  return String(process.env[name] || "").trim().toLowerCase() === "true";
}

function shouldUseSdkForLane(lane) {
  const normalizedLane = normalizeLane(lane);
  const backendMode = getExecutionBackendMode();

  if (!normalizedLane || normalizedLane === "clarification") {
    return false;
  }

  if (LEGACY_LANES.has(normalizedLane)) {
    return false;
  }

  if (backendMode === "legacy") {
    return false;
  }

  if (backendMode === "sdk") {
    return AGENTIC_LANES.has(normalizedLane);
  }

  return (
    (normalizedLane === "project_knowledge" && isEnvTrue("USE_SDK_FOR_PROJECT_KNOWLEDGE"))
    || (normalizedLane === "external_research" && isEnvTrue("USE_SDK_FOR_EXTERNAL_RESEARCH"))
    || (normalizedLane === "file_action" && isEnvTrue("USE_SDK_FOR_FILE_ACTION"))
    || (normalizedLane === "general" && isEnvTrue("USE_SDK_FOR_GENERAL"))
  );
}

function collectContentTexts(source) {
  const values = [];

  const addValue = (value) => {
    const text = cleanSingleLine(value || "", 4000);
    if (text) {
      values.push(text);
    }
  };

  addValue(source?.latestUserMessage);
  addValue(source?.task?.goal);
  addValue(source?.task?.title);
  addValue(source?.run?.task?.goal);
  addValue(source?.run?.task?.title);

  const messages = Array.isArray(source?.messages)
    ? source.messages
    : Array.isArray(source?.inputMessages)
      ? source.inputMessages
      : [];

  for (const message of messages) {
    if (!message || message.role !== "user") {
      continue;
    }

    if (typeof message.contentText === "string") {
      addValue(message.contentText);
      continue;
    }

    if (typeof message.content === "string") {
      addValue(message.content);
      continue;
    }

    if (Array.isArray(message.content)) {
      addValue(message.content.map((item) => item?.text || "").join(" "));
    }
  }

  return values;
}

function analyzeCompoundTask(source = {}) {
  const texts = collectContentTexts(source);
  const combinedText = texts.join(" \n ").trim();
  const operations = Object.entries(COMPOUND_OPERATION_PATTERNS)
    .filter(([, patterns]) => patterns.some((pattern) => pattern.test(combinedText)))
    .map(([operation]) => operation);

  const normalizedRouteKey = cleanSingleLine(extractRouteKey(source), 120);
  const normalizedLane = normalizeLane(source?.lane || normalizedRouteKey);
  const operationSet = new Set(operations);
  const distinctCount = operationSet.size;
  const hasExternalAndWrite = operationSet.has("external_research") && operationSet.has("file_action");
  const hasProjectSearchAndWrite = operationSet.has("project_knowledge") && operationSet.has("file_action");
  const hasDiagnosticsAndWrite = operationSet.has("diagnostics") && operationSet.has("file_action");

  const isCompound = (
    distinctCount >= 2
    || hasExternalAndWrite
    || hasProjectSearchAndWrite
    || hasDiagnosticsAndWrite
  );

  const shouldOverrideToGeneral = isCompound && (
    normalizedLane === "file_action"
    || normalizedLane === "project_knowledge"
    || normalizedLane === "external_research"
  );

  return {
    isCompound,
    operations,
    distinctCount,
    shouldOverrideToGeneral,
    reason: isCompound
      ? `Detected mixed operation families: ${operations.join(", ")}.`
      : "",
  };
}

function extractFirstUrl(source = {}) {
  const texts = collectContentTexts(source);
  for (const text of texts) {
    const match = String(text || "").match(/https?:\/\/[^\s`)"'>]+/i);
    if (match) {
      return match[0];
    }
  }
  return "";
}

function extractTargetFilePath(source = {}) {
  const texts = collectContentTexts(source);
  for (const text of texts) {
    const namedFile = String(text || "").match(/(?:файл|file)\s+["'`]?([A-Za-z0-9_./-]+\.[A-Za-z0-9_-]+)["'`]?/i);
    if (namedFile?.[1]) {
      return namedFile[1];
    }

    const genericFile = String(text || "").match(/\b([A-Za-z0-9_./-]+\.(txt|md|json|js|ts|tsx|jsx|html|css|yml|yaml))\b/i);
    if (genericFile?.[1]) {
      return genericFile[1];
    }
  }
  return "";
}

function buildDecompositionTasks(source = {}, lane, compound) {
  const tasks = [];
  const url = extractFirstUrl(source);
  const path = extractTargetFilePath(source);
  const normalizedLane = normalizeLane(lane);
  const operationSet = new Set(compound?.operations || []);

  if (operationSet.has("external_research") && url) {
    tasks.push({
      id: "step1",
      type: "external_fetch",
      lane: "external_research",
      goal: "Получить содержимое по внешнему URL.",
      input: { url },
      dependsOn: [],
    });
  }

  if (operationSet.has("project_knowledge")) {
    tasks.push({
      id: tasks.length ? `step${tasks.length + 1}` : "step1",
      type: "project_search",
      lane: "project_knowledge",
      goal: "Найти нужные данные в проектном knowledge/RAG контексте.",
      input: {},
      dependsOn: [],
    });
  }

  if (operationSet.has("diagnostics")) {
    tasks.push({
      id: tasks.length ? `step${tasks.length + 1}` : "step1",
      type: "diagnostics_check",
      lane: "diagnostics",
      goal: "Проверить ошибки, логи или текущее состояние перед изменениями.",
      input: {},
      dependsOn: [],
    });
  }

  if (operationSet.has("file_action")) {
    const previousTaskId = tasks.length ? tasks[tasks.length - 1].id : null;
    tasks.push({
      id: `step${tasks.length + 1}`,
      type: "file_write",
      lane: "file_action",
      goal: path
        ? `Создать или обновить файл ${path}.`
        : "Создать или обновить целевой файл.",
      input: {
        ...(path ? { path } : {}),
        ...(previousTaskId ? { source: previousTaskId } : {}),
      },
      dependsOn: previousTaskId ? [previousTaskId] : [],
    });
  }

  if (!tasks.length) {
    tasks.push({
      id: "step1",
      type: "general_task",
      lane: normalizedLane || "general",
      goal: "Выполнить задачу через общий runtime без отдельной декомпозиции.",
      input: {},
      dependsOn: [],
    });
  }

  return tasks;
}

function buildDecompositionPlan(source = {}, lane, compound) {
  const normalizedLane = normalizeLane(lane);
  const isCompound = compound?.isCompound === true;

  return {
    strategy: isCompound ? "decompose" : "single_lane",
    reason: isCompound
      ? cleanSingleLine(compound.reason || "Compound task detected.", 240)
      : `Single-lane execution is sufficient for "${normalizedLane || "general"}".`,
    tasks: isCompound ? buildDecompositionTasks(source, normalizedLane, compound) : [],
  };
}

function extractDecompositionExecution(source = {}) {
  const direct = source?.decompositionExecution;
  if (direct && typeof direct === "object" && !Array.isArray(direct)) {
    return direct;
  }

  const workflowState = source?.workflow?.state && typeof source.workflow.state === "object"
    ? source.workflow.state
    : {};
  const workflowDirect = workflowState.decompositionExecution;
  if (workflowDirect && typeof workflowDirect === "object" && !Array.isArray(workflowDirect)) {
    return workflowDirect;
  }

  const nested = workflowState.agentLoopResult?.rawSdkResult?.decompositionExecution;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    return nested;
  }

  return null;
}

function extractRouteKey(source) {
  if (!source || typeof source !== "object") {
    return "";
  }

  return cleanSingleLine(
    source.routeKey
    || source.routerDecision
    || source.routingDecision?.edgeKey
    || source.routingDecision
    || source.workflow?.state?.routerDecision
    || source.workflow?.state?.routingDecision?.edgeKey
    || source.workflow?.state?.routingDecision
    || "",
    120,
  );
}

function extractLane(source) {
  const directLane = normalizeLane(source?.lane || source?.task?.lane || source?.task?.expectedAction || "");
  if (directLane) {
    return directLane;
  }

  const routeKey = extractRouteKey(source);
  return normalizeLane(routeKey);
}

function resolveLaneDispatch(source = {}) {
  const lane = extractLane(source);
  const backendMode = getExecutionBackendMode();
  const compound = analyzeCompoundTask(source);
  const decompositionExecution = extractDecompositionExecution(source);
  const decompositionPlan = decompositionExecution?.plan && typeof decompositionExecution.plan === "object"
    ? decompositionExecution.plan
    : buildDecompositionPlan(source, lane, compound);

  if (!lane) {
    return {
      lane: "",
      routeKey: extractRouteKey(source),
      executionBackend: "legacy",
      backendMode,
      reason: "No workflow lane was resolved.",
      compoundTask: compound,
      executionStrategy: compound.isCompound ? "decompose" : "single_lane",
      decompositionPlan,
      decompositionExecution,
    };
  }

  if (lane === "clarification") {
    return {
      lane,
      routeKey: extractRouteKey(source),
      executionBackend: "blocked",
      backendMode,
      reason: "The workflow explicitly requested clarification.",
      compoundTask: compound,
      executionStrategy: compound.isCompound ? "decompose" : "single_lane",
      decompositionPlan,
      decompositionExecution,
    };
  }

  const effectiveLane = compound.shouldOverrideToGeneral ? "general" : lane;
  const effectiveRouteKey = compound.shouldOverrideToGeneral
    ? "route_general"
    : extractRouteKey(source);
  const effectiveReason = compound.shouldOverrideToGeneral
    ? `Compound task override: ${compound.reason} Use general lane until step decomposition executor is enabled.`
    : (
        compound.isCompound
          ? `Compound task detected but kept on lane "${lane}" because it already supports broad execution.`
          : ""
      );

  if (shouldUseSdkForLane(effectiveLane)) {
    return {
      lane: effectiveLane,
      routeKey: effectiveRouteKey,
      executionBackend: "sdk",
      backendMode,
      reason: effectiveReason || `Lane "${effectiveLane}" is enabled for Agents SDK execution.`,
      compoundTask: compound,
      executionStrategy: compound.isCompound ? "decompose" : "single_lane",
      decompositionPlan,
      decompositionExecution,
    };
  }

  return {
    lane: effectiveLane,
    routeKey: effectiveRouteKey,
    executionBackend: "legacy",
    backendMode,
    reason: effectiveReason || (
      LEGACY_LANES.has(effectiveLane)
        ? `Lane "${effectiveLane}" stays on the legacy deterministic runtime.`
        : `Lane "${effectiveLane}" is not enabled for Agents SDK yet.`
    ),
    compoundTask: compound,
    executionStrategy: compound.isCompound ? "decompose" : "single_lane",
    decompositionPlan,
    decompositionExecution,
  };
}

module.exports = {
  AGENTIC_LANES,
  COMPOUND_OPERATION_PATTERNS,
  LEGACY_LANES,
  ROUTE_TO_LANE,
  analyzeCompoundTask,
  buildDecompositionPlan,
  extractDecompositionExecution,
  extractLane,
  extractRouteKey,
  getExecutionBackendMode,
  normalizeLane,
  resolveLaneDispatch,
  shouldUseSdkForLane,
};
