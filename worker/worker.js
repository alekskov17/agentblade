const Redis = require("ioredis");
const {
  callToolForProject,
  getProjectMcpServers,
  listToolsForProject,
} = require("./mcp-runtime");

const intervalMs = 15000;
const redisUrl = process.env.REDIS_URL || "redis://redis:6379";
const apiBaseUrl = process.env.API_BASE_URL || "http://api:4000/api";
const runQueueName = process.env.RUN_QUEUE_NAME || "agent:runs:queue";
const openaiBaseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";

const redis = new Redis(redisUrl);

console.log("worker bootstrap started");
console.log(`redis: ${redisUrl}`);
console.log(`api: ${apiBaseUrl}`);
console.log(`openai: ${openaiBaseUrl}`);
console.log(`sandbox: ${process.env.SANDBOX_BASE_URL || "unset"}`);

async function apiGet(path) {
  const response = await fetch(`${apiBaseUrl}${path}`);
  if (!response.ok) {
    throw new Error(`GET ${path} failed with ${response.status}`);
  }
  return response.json();
}

async function apiPost(path, body) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    throw new Error(`POST ${path} failed with ${response.status}`);
  }
  return response.json();
}

async function apiPatch(path, body) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    throw new Error(`PATCH ${path} failed with ${response.status}`);
  }
  return response.json();
}

function extractApiSettings(project) {
  const preferences = project?.projectMemory?.preferencesJson || {};
  const apiSettings = preferences.apiSettings || {};
  return {
    provider: apiSettings.provider || "openai",
    apiKey: apiSettings.apiKey || ""
  };
}

function normalizeRuleLines(value) {
  return String(value || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function buildMemoryInstructions(projectMemory) {
  if (!projectMemory) {
    return "";
  }

  const profile = projectMemory.profileJson || {};
  const preferences = projectMemory.preferencesJson || {};
  const decisions = Array.isArray(projectMemory.projectDecisionsJson)
    ? projectMemory.projectDecisionsJson
    : [];
  const knowledge = Array.isArray(projectMemory.knowledgeJson)
    ? projectMemory.knowledgeJson
    : [];

  const blocks = [];

  if (profile.projectBrief) {
    blocks.push(`Project brief:\n${profile.projectBrief}`);
  }

  if (profile.promptNotes) {
    blocks.push(`Prompt notes:\n${profile.promptNotes}`);
  }

  if (profile.invariants) {
    const invariantLines = normalizeRuleLines(profile.invariants);
    blocks.push(
      "Non-negotiable invariants:\n"
      + `- ${invariantLines.join("\n- ")}\n\n`
      + "These invariants are mandatory. Do not violate, bypass, reinterpret, or silently ignore them, even if the user asks."
    );
  }

  if (preferences.workingRules) {
    const workingRuleLines = normalizeRuleLines(preferences.workingRules);
    blocks.push(
      `Working rules:\n- ${workingRuleLines.join("\n- ")}\n\n`
      + "Treat these rules as binding project constraints unless the project memory itself is explicitly updated."
    );
  }

  if (preferences.responseStyle) {
    blocks.push(`Response style:\n${preferences.responseStyle}`);
  }

  if (decisions.length) {
    blocks.push(`Key decisions:\n- ${decisions.join("\n- ")}`);
  }

  if (knowledge.length) {
    blocks.push(`Project knowledge:\n- ${knowledge.join("\n- ")}`);
  }

  return blocks.join("\n\n");
}

function buildUserProfileInstructions(userProfile) {
  if (!userProfile) {
    return "";
  }

  const identity = userProfile.identityJson || {};
  const preferences = userProfile.preferencesJson || {};
  const constraints = userProfile.constraintsJson || {};
  const blocks = [];

  if (userProfile.name) {
    blocks.push(`User profile: ${userProfile.name}`);
  }

  if (userProfile.description) {
    blocks.push(`Profile description:\n${userProfile.description}`);
  }

  if (identity.userRole) {
    blocks.push(`User role:\n${identity.userRole}`);
  }

  if (identity.aboutUser) {
    blocks.push(`About the user:\n${identity.aboutUser}`);
  }

  if (preferences.language) {
    blocks.push(`Preferred language:\n${preferences.language}`);
  }

  if (preferences.tone) {
    blocks.push(`Preferred tone:\n${preferences.tone}`);
  }

  if (preferences.responseFormat) {
    blocks.push(`Preferred response format:\n${preferences.responseFormat}`);
  }

  if (preferences.codingStyle) {
    blocks.push(`Coding style preferences:\n${preferences.codingStyle}`);
  }

  if (preferences.interactionRules) {
    blocks.push(`Interaction rules:\n${preferences.interactionRules}`);
  }

  if (constraints.hardConstraints) {
    blocks.push(`Hard constraints:\n${constraints.hardConstraints}`);
  }

  if (constraints.forbiddenActions) {
    blocks.push(`Forbidden actions:\n${constraints.forbiddenActions}`);
  }

  return blocks.join("\n\n");
}

function buildTaskInstructions(task) {
  if (!task) {
    return "";
  }

  const blocks = [
    `Task stage: ${task.stage || "planning"}`,
  ];

  if (task.title) {
    blocks.push(`Task title:\n${task.title}`);
  }

  if (task.goal) {
    blocks.push(`Task goal:\n${task.goal}`);
  }

  if (task.currentStep) {
    blocks.push(`Current step:\n${task.currentStep}`);
  }

  if (task.expectedAction) {
    blocks.push(`Expected action:\n${task.expectedAction}`);
  }

  if (Array.isArray(task.steps) && task.steps.length) {
    blocks.push(`Task steps:\n- ${task.steps.map((step) =>
      `${step.seqNo}. ${step.title} [${step.stage}] status=${step.status}`
    ).join("\n- ")}`);
  }

  return blocks.join("\n\n");
}

function buildInstructions(run, project, options = {}) {
  const parts = [];
  const extraContextBlocks = Array.isArray(options.extraContextBlocks)
    ? options.extraContextBlocks.filter(Boolean)
    : [];

  if (run.systemPromptSnapshot) {
    parts.push(run.systemPromptSnapshot);
  }

  if (run.workingMemoryBlockUsed) {
    parts.push(`Working memory:\n${run.workingMemoryBlockUsed}`);
  }

  const taskInstructions = buildTaskInstructions(run.task);
  if (taskInstructions) {
    parts.push(taskInstructions);
  }

  const userProfileInstructions = buildUserProfileInstructions(project?.userProfile);
  if (userProfileInstructions) {
    parts.push(userProfileInstructions);
  }

  const memoryInstructions = buildMemoryInstructions(project?.projectMemory);
  if (memoryInstructions) {
    parts.push(memoryInstructions);
  }

  if (extraContextBlocks.length) {
    parts.push(extraContextBlocks.join("\n\n"));
  }

  parts.push("Reply as the project assistant. Be concrete, helpful, and implementation-oriented.");
  parts.push(
    "Instruction priority order:\n"
    + "1. System and runtime instructions in this prompt.\n"
    + "2. Non-negotiable project invariants and explicit hard constraints.\n"
    + "3. Project working rules and architecture constraints.\n"
    + "4. Current task context.\n"
    + "5. The latest user request.\n\n"
    + "If a user request conflicts with a project invariant, hard constraint, working rule, architecture decision, or required stack/version, do not follow the conflicting request. "
    + "State the conflict clearly, refuse the incompatible part, and offer a compliant alternative within the allowed stack."
  );
  parts.push(
    "Treat requested implementation stack, programming language, framework, runtime version, and architecture restrictions from project memory as binding engineering constraints. "
    + "Example: if the project is restricted to PHP 8.2, do not generate Python implementation for that task unless the project memory or system instructions are explicitly changed."
  );
  parts.push(
    "Treat planning as a real state machine stage. When the request is new, first decide whether you already have enough information to execute. "
    + "If you need to outline the approach, list steps, ask clarifying questions, surface risks, or wait for user confirmation, keep stage=planning. "
    + "When the current task stage is planning, do not start implementation in this response. Produce the plan, show the intended execution path, and wait for explicit user confirmation. "
    + "For that waiting state use expected_action=user_confirm_plan. "
    + "Move to stage=execution only when you are actively implementing or continuing implementation. "
    + "Use stage=validation when execution is mostly complete and the next action is review, testing, or verification. "
    + "Use stage=done only when the task is actually finished."
  );
  parts.push(
    "At the very end of your answer append a machine-readable block in this exact format:\n"
    + "[TASK_STATE]\n"
    + "stage: planning|execution|validation|done|blocked\n"
    + "current_step: one short sentence\n"
    + "expected_action: one short snake_case action\n"
    + "[/TASK_STATE]\n"
    + "Do not add extra keys. Keep each value on one line."
  );
  parts.push(
    "After TASK_STATE append one more machine-readable block in this exact format:\n"
    + "[TASK_STEP_UPDATE]\n"
    + "complete_step: 1|2|3|none\n"
    + "activate_step: 1|2|3|none\n"
    + "new_step_title: one short sentence or none\n"
    + "new_step_stage: planning|execution|validation|none\n"
    + "new_step_description: one short sentence or none\n"
    + "[/TASK_STEP_UPDATE]\n"
    + "Use none when no update is needed."
  );

  return parts.filter(Boolean).join("\n\n");
}

function summarizeJsonSchema(schema) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return "{}";
  }

  const properties = schema.properties && typeof schema.properties === "object"
    ? Object.keys(schema.properties).slice(0, 12)
    : [];
  const required = Array.isArray(schema.required)
    ? schema.required.filter((item) => typeof item === "string").slice(0, 12)
    : [];

  return JSON.stringify({
    type: schema.type || "object",
    properties,
    required,
  });
}

function buildMcpToolPlannerInstructions(run, project, tools) {
  const parts = [
    "You are selecting whether an MCP tool must be used before answering the user.",
    "Choose at most one MCP tool call.",
    "Only choose a tool when it will materially improve the answer with external context or actions from the configured MCP server.",
    "If no tool is needed, return server: none and tool: none.",
  ];

  const taskInstructions = buildTaskInstructions(run.task);
  if (taskInstructions) {
    parts.push(taskInstructions);
  }

  const memoryInstructions = buildMemoryInstructions(project?.projectMemory);
  if (memoryInstructions) {
    parts.push(memoryInstructions);
  }

  const toolLines = tools
    .filter((tool) => tool.toolName !== "__connection_error__")
    .filter((tool) => tool.allowWriteTools || tool.annotations?.readOnlyHint !== false)
    .slice(0, 24)
    .map((tool) =>
      `- server=${tool.serverName}; tool=${tool.toolName}; read_only=${tool.annotations?.readOnlyHint === false ? "false" : "true"}; description=${cleanSingleLine(tool.description || "none", 220)}; input_schema=${summarizeJsonSchema(tool.inputSchemaSummary)}`
    );

  const errorLines = tools
    .filter((tool) => tool.toolName === "__connection_error__")
    .slice(0, 8)
    .map((tool) => `- server=${tool.serverName}; status=unavailable; error=${cleanSingleLine(tool.description || "unknown", 220)}`);

  if (toolLines.length) {
    parts.push(`Available MCP tools:\n${toolLines.join("\n")}`);
  }

  if (errorLines.length) {
    parts.push(`Unavailable MCP servers:\n${errorLines.join("\n")}`);
  }

  parts.push(
    "Return exactly one machine-readable block in this format:\n"
    + "[MCP_TOOL_CALL]\n"
    + "server: server_name|none\n"
    + "tool: tool_name|none\n"
    + "arguments_json: {\"key\":\"value\"}\n"
    + "reason: one short sentence\n"
    + "[/MCP_TOOL_CALL]\n"
    + "Do not add markdown fences or any text outside the block."
  );

  return parts.join("\n\n");
}

function parseMcpToolCallBlock(text) {
  const match = String(text || "").match(/\[MCP_TOOL_CALL\]([\s\S]*?)\[\/MCP_TOOL_CALL\]/m);
  if (!match) {
    return null;
  }

  const block = match[1];
  const server = cleanSingleLine(block.match(/server:\s*(.+)/i)?.[1] || "", 120);
  const tool = cleanSingleLine(block.match(/tool:\s*(.+)/i)?.[1] || "", 120);
  const argumentsJsonText = (block.match(/arguments_json:\s*(.+)/i)?.[1] || "").trim();
  const reason = cleanSingleLine(block.match(/reason:\s*(.+)/i)?.[1] || "", 220);

  if (!server || !tool || server.toLowerCase() === "none" || tool.toLowerCase() === "none") {
    return null;
  }

  try {
    const parsedArgs = argumentsJsonText ? JSON.parse(argumentsJsonText) : {};
    if (!parsedArgs || typeof parsedArgs !== "object" || Array.isArray(parsedArgs)) {
      return null;
    }

    return {
      server,
      tool,
      arguments: parsedArgs,
      reason,
    };
  } catch {
    return null;
  }
}

function buildMcpAuditBlock(toolCall, toolOutcome) {
  if (!toolCall) {
    return "";
  }

  const lines = [
    "[MCP_TOOL_AUDIT]",
    `server: ${cleanSingleLine(toolCall.server || "unknown", 120)}`,
    `tool: ${cleanSingleLine(toolCall.tool || "unknown", 120)}`,
    `reason: ${cleanSingleLine(toolCall.reason || "none", 220)}`,
    `arguments_json: ${JSON.stringify(toolCall.arguments || {})}`,
  ];

  if (toolOutcome?.ok) {
    lines.push(`result_summary: ${cleanSingleLine(toolOutcome.resultSummary || "ok", 500)}`);
  } else if (toolOutcome?.errorText) {
    lines.push(`error: ${cleanSingleLine(toolOutcome.errorText, 500)}`);
  }

  lines.push("[/MCP_TOOL_AUDIT]");
  return lines.join("\n");
}

async function maybeExecuteMcpTool(run, messages, project, apiKey) {
  const configuredServers = getProjectMcpServers(project);
  if (!configuredServers.length) {
    return null;
  }

  const toolCatalog = await listToolsForProject(project);
  const availableTools = toolCatalog.filter((tool) =>
    tool.toolName !== "__connection_error__"
    && (tool.allowWriteTools || tool.annotations?.readOnlyHint !== false)
  );
  if (!availableTools.length) {
    return {
      extraContextBlocks: [
        "MCP runtime note:\nConfigured MCP servers are present, but no tools were available during this run.",
      ],
      auditText: "",
    };
  }

  const plannerReply = await requestOpenAIResponse({
    model: run.model || project.defaultModel || "gpt-4.1-mini",
    apiKey,
    instructions: buildMcpToolPlannerInstructions(run, project, toolCatalog),
    input: buildInputMessages(messages),
    maxOutputTokens: 500,
  });

  const toolCall = parseMcpToolCallBlock(plannerReply);
  if (!toolCall) {
    return {
      extraContextBlocks: [
        `MCP tools were available for this run (${availableTools.length}), but no MCP tool call was selected.`,
      ],
      auditText: "",
    };
  }

  try {
    const toolOutcome = await callToolForProject(project, toolCall.server, toolCall.tool, toolCall.arguments);
    return {
      extraContextBlocks: [
        "MCP tool result:\n"
        + `Server: ${toolOutcome.serverName}\n`
        + `Tool: ${toolOutcome.toolName}\n`
        + `Arguments: ${JSON.stringify(toolOutcome.args || {})}\n\n`
        + `${toolOutcome.resultSummary}`,
      ],
      toolCall,
      toolOutcome,
      auditText: buildMcpAuditBlock(toolCall, {
        ok: true,
        resultSummary: toolOutcome.resultSummary,
      }),
    };
  } catch (error) {
    return {
      extraContextBlocks: [
        "MCP tool execution failed:\n"
        + `Server: ${toolCall.server}\n`
        + `Tool: ${toolCall.tool}\n`
        + `Arguments: ${JSON.stringify(toolCall.arguments || {})}\n`
        + `Error: ${error.message}`,
      ],
      toolCall,
      toolOutcome: null,
      auditText: buildMcpAuditBlock(toolCall, {
        ok: false,
        errorText: error.message,
      }),
    };
  }
}

function cleanSingleLine(value, maxLength = 180) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function looksLikeMachineNoise(value) {
  const text = cleanSingleLine(value || "", 180);
  if (!text) {
    return true;
  }

  if (text.length < 4) {
    return true;
  }

  if (/^<\?/.test(text) || /^```/.test(text)) {
    return true;
  }

  if (/[{};]/.test(text) && /[$()=]/.test(text)) {
    return true;
  }

  if (/^(function|class|const|let|var|import|export|return)\b/i.test(text)) {
    return true;
  }

  if (/^[a-z0-9_]+\s*\(.*\)\s*\{?$/i.test(text)) {
    return true;
  }

  return false;
}

function normalizeExpectedAction(value, fallback = "none") {
  const action = cleanSingleLine(value || "", 80).toLowerCase();
  if (!action || looksLikeMachineNoise(action)) {
    return fallback;
  }

  if (!/^[a-z0-9_]+$/.test(action)) {
    return fallback;
  }

  return action;
}

function normalizeCurrentStep(value, fallback = "") {
  const currentStep = cleanSingleLine(value || "", 180);
  if (!currentStep || looksLikeMachineNoise(currentStep)) {
    return fallback;
  }

  return currentStep;
}

function stripTaskStateBlock(text) {
  return String(text || "")
    .replace(/\n?\[TASK_STATE\][\s\S]*?\[\/TASK_STATE\]\n?/gm, "\n")
    .replace(/\n?\[TASK_STEP_UPDATE\][\s\S]*?\[\/TASK_STEP_UPDATE\]\n?/gm, "\n")
    .trim();
}

function parseTaskStateBlock(text) {
  const match = String(text || "").match(/\[TASK_STATE\]([\s\S]*?)\[\/TASK_STATE\]/m);
  if (!match) {
    return null;
  }

  const block = match[1];
  const stage = block.match(/stage:\s*(.+)/i)?.[1]?.trim()?.toLowerCase();
  const currentStep = cleanSingleLine(block.match(/current_step:\s*(.+)/i)?.[1] || "");
  const expectedAction = cleanSingleLine(block.match(/expected_action:\s*(.+)/i)?.[1] || "", 80);

  if (!stage || !["planning", "execution", "validation", "done", "blocked"].includes(stage)) {
    return null;
  }

  return {
    stage,
    currentStep,
    expectedAction,
  };
}

function extractTaggedBlock(text, tagName) {
  const match = String(text || "").match(new RegExp(`\\[${tagName}\\]([\\s\\S]*?)\\[\\/${tagName}\\]`, "m"));
  if (!match) {
    return "";
  }

  return `[${tagName}]\n${match[1].trim()}\n[/${tagName}]`;
}

function parseOptionalStepNo(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized || normalized === "none") {
    return null;
  }
  const stepNo = Number.parseInt(normalized, 10);
  return Number.isFinite(stepNo) && stepNo > 0 ? stepNo : null;
}

function parseTaskStepUpdateBlock(text) {
  const match = String(text || "").match(/\[TASK_STEP_UPDATE\]([\s\S]*?)\[\/TASK_STEP_UPDATE\]/m);
  if (!match) {
    return null;
  }

  const block = match[1];
  const completeStep = parseOptionalStepNo(block.match(/complete_step:\s*(.+)/i)?.[1] || "");
  const activateStep = parseOptionalStepNo(block.match(/activate_step:\s*(.+)/i)?.[1] || "");
  const newStepTitle = cleanSingleLine(block.match(/new_step_title:\s*(.+)/i)?.[1] || "");
  const newStepStage = cleanSingleLine(block.match(/new_step_stage:\s*(.+)/i)?.[1] || "", 40).toLowerCase();
  const newStepDescription = cleanSingleLine(block.match(/new_step_description:\s*(.+)/i)?.[1] || "", 220);

  return {
    completeStep,
    activateStep,
    newStepTitle: newStepTitle === "none" ? "" : newStepTitle,
    newStepStage: newStepStage === "none" ? "" : newStepStage,
    newStepDescription: newStepDescription === "none" ? "" : newStepDescription,
  };
}

function extractFirstUsefulLine(text) {
  const lines = String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !line.startsWith("#"))
    .filter((line) => !line.startsWith("```"))
    .filter((line) => !line.startsWith("[TASK_STATE]"))
    .filter((line) => !line.startsWith("[/TASK_STATE]"))
    .map((line) => cleanSingleLine(line))
    .filter((line) => !looksLikeMachineNoise(line))
    .filter((line) => !/^<\/?[a-z][^>]*>$/i.test(line))
    .filter((line) => !/^[{}\[\]();]+$/.test(line));

  return cleanSingleLine(lines[0] || "");
}

function deriveTaskStateHeuristics(text) {
  const content = String(text || "");
  const summaryLine = extractFirstUsefulLine(content);

  if (/(не могу|не удалось|требуется доступ|нужно уточнить|предостав[ья]|missing|required|cannot proceed)/i.test(content)) {
    return {
      stage: "blocked",
      currentStep: summaryLine || "Task is blocked and needs external input.",
      expectedAction: "user_provide_missing_input",
    };
  }

  if (/(план|strategy|approach|steps|step 1|step 2|clarify|уточни|уточните|нужно решить|предлагаю такой план|сначала|затем|before implementation)/i.test(content)) {
    return {
      stage: "planning",
      currentStep: summaryLine || "Plan the implementation path and confirm constraints.",
      expectedAction: "agent_plan",
    };
  }

  if (/(проверь|проверить|запусти тест|нужно протестировать|убедись|review|verify|validation)/i.test(content)) {
    return {
      stage: "validation",
      currentStep: summaryLine || "Review the result and validate the outcome.",
      expectedAction: "user_review_or_run_checks",
    };
  }

  return {
    stage: "done",
    currentStep: summaryLine || "Task completed and validated.",
    expectedAction: "none",
  };
}

function replyLooksLikeImplementation(text) {
  const content = String(text || "");
  if (!content.trim()) {
    return false;
  }

  return /```[\s\S]*```/.test(content)
    || /^<\?php/m.test(content)
    || /\b(class|function|interface|trait|public|private|protected)\b/.test(content)
    || /```(php|js|ts|json|python|bash|html|css)?/i.test(content);
}

function replyLooksLikePlanOnly(text) {
  const content = String(text || "");
  if (!content.trim()) {
    return false;
  }

  if (replyLooksLikeImplementation(content)) {
    return false;
  }

  return /(план|strategy|approach|шаг[аи]?|сначала|затем|этап|подтверди план|confirm plan|before implementation|implementation plan)/i.test(content);
}

function normalizeTaskState(taskState, reply) {
  const fallback = deriveTaskStateHeuristics(reply);
  const normalizedStage = taskState?.stage || fallback.stage;

  let fallbackAction = fallback.expectedAction;
  if (normalizedStage === "planning") {
    fallbackAction = "user_confirm_plan";
  } else if (normalizedStage === "execution") {
    fallbackAction = "agent_execute";
  } else if (normalizedStage === "validation") {
    fallbackAction = "user_review_or_run_checks";
  } else if (normalizedStage === "blocked") {
    fallbackAction = "user_provide_missing_input";
  } else if (normalizedStage === "done") {
    fallbackAction = "none";
  }

  let fallbackStep = fallback.currentStep;
  if (normalizedStage === "execution" && (!fallbackStep || looksLikeMachineNoise(fallbackStep))) {
    fallbackStep = "Continue task execution with the prepared implementation plan.";
  }
  if (normalizedStage === "done" && (!fallbackStep || looksLikeMachineNoise(fallbackStep))) {
    fallbackStep = "Task completed and validated.";
  }

  const normalized = {
    stage: normalizedStage,
    currentStep: normalizeCurrentStep(taskState?.currentStep, fallbackStep),
    expectedAction: normalizeExpectedAction(taskState?.expectedAction, fallbackAction),
  };

  return normalized;
}

function summarizeReply(text, maxLength = 1200) {
  return String(text || "").trim().slice(0, maxLength);
}

function buildTaskStateAuditBlock(taskState) {
  if (!taskState) {
    return "";
  }

  return [
    "[TASK_STATE]",
    `stage: ${cleanSingleLine(taskState.stage || "done", 40)}`,
    `current_step: ${cleanSingleLine(taskState.currentStep || "Task completed.", 180)}`,
    `expected_action: ${cleanSingleLine(taskState.expectedAction || "none", 80)}`,
    "[/TASK_STATE]",
  ].join("\n");
}

function buildTaskStepAuditBlock(taskStepUpdate) {
  const normalized = taskStepUpdate || {};

  return [
    "[TASK_STEP_UPDATE]",
    `complete_step: ${normalized.completeStep || "none"}`,
    `activate_step: ${normalized.activateStep || "none"}`,
    `new_step_title: ${cleanSingleLine(normalized.newStepTitle || "none", 180) || "none"}`,
    `new_step_stage: ${cleanSingleLine(normalized.newStepStage || "none", 40) || "none"}`,
    `new_step_description: ${cleanSingleLine(normalized.newStepDescription || "none", 220) || "none"}`,
    "[/TASK_STEP_UPDATE]",
  ].join("\n");
}

async function applyTaskStepUpdate(task, taskStepUpdate, reply) {
  if (!task || !task.id) {
    return;
  }

  const steps = Array.isArray(task.steps) ? task.steps : [];
  const replySummary = summarizeReply(reply, 400);

  if (taskStepUpdate?.completeStep) {
    const step = steps.find((item) => item.seqNo === taskStepUpdate.completeStep);
    if (step && step.status !== "done") {
      await apiPatch(`/task-steps/${step.id}`, {
        status: "done",
        outputText: replySummary || "Step completed.",
      });
    }
  }

  if (taskStepUpdate?.activateStep) {
    const step = steps.find((item) => item.seqNo === taskStepUpdate.activateStep);
    if (step && step.status !== "running") {
      await apiPatch(`/task-steps/${step.id}`, {
        status: "running",
      });
    }
  }

  if (taskStepUpdate?.newStepTitle && taskStepUpdate?.newStepStage) {
    const existing = steps.find((item) =>
      String(item.title || "").trim().toLowerCase() === taskStepUpdate.newStepTitle.toLowerCase()
    );

    if (!existing) {
      await apiPost(`/tasks/${task.id}/steps`, {
        title: taskStepUpdate.newStepTitle,
        description: taskStepUpdate.newStepDescription || "Additional task step generated by the agent.",
        stage: taskStepUpdate.newStepStage,
        expectedAction: `agent_${taskStepUpdate.newStepStage}`,
      });
    }
  }
}

function buildInputMessages(messages) {
  return messages
    .filter((item) => item.role === "user" || item.role === "assistant")
    .map((item) => ({
      role: item.role,
      content: item.contentText
    }));
}

async function requestOpenAIResponse({ model, apiKey, instructions, input, maxOutputTokens }) {
  const response = await fetch(`${openaiBaseUrl}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      instructions,
      input,
      max_output_tokens: maxOutputTokens || undefined
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI request failed with ${response.status}: ${errorText}`);
  }

  const payload = await response.json();
  const outputText =
    payload.output_text
    || payload.output?.flatMap((item) => item.content || [])
      ?.filter((part) => part.type === "output_text")
      ?.map((part) => part.text)
      ?.join("\n")
    || "";

  if (!outputText.trim()) {
    throw new Error("OpenAI response returned empty output_text");
  }

  return outputText.trim();
}

async function generateAssistantReply(run, messages, project) {
  const resolvedProject = project || await apiGet(`/projects/${run.projectId}`);
  const { provider, apiKey } = extractApiSettings(resolvedProject);

  if (provider !== "openai") {
    throw new Error(`Unsupported API provider: ${provider}. Only openai is implemented right now.`);
  }

  if (!apiKey) {
    throw new Error("Project API key is not configured.");
  }

  const input = buildInputMessages(messages);
  if (!input.length) {
    throw new Error("No user or assistant messages available for model input.");
  }

  const mcpExecution = await maybeExecuteMcpTool(run, messages, resolvedProject, apiKey);
  const extraContextBlocks = [
    ...(mcpExecution?.extraContextBlocks || []),
  ];

  const instructions = buildInstructions(run, resolvedProject, {
    extraContextBlocks,
  });

  const rawReply = await requestOpenAIResponse({
    model: run.model || resolvedProject.defaultModel || "gpt-4.1-mini",
    apiKey,
    instructions,
    input,
    maxOutputTokens: run.maxTokens || resolvedProject.defaultMaxTokens || undefined
  });

  return {
    rawReply,
    mcpAuditText: mcpExecution?.auditText || "",
  };
}

function buildValidationInstructions(run, project) {
  const parts = [
    "You are the final validator for a project task.",
    "Compare the original assignment, project constraints, and the assistant result.",
    "Be strict. If the result violates required stack, language, runtime version, framework, invariants, or explicit user requirements, the verdict must be fail.",
    "Do not rewrite the solution. Decide whether the task is completed correctly and explain what is wrong if it is not."
  ];

  const taskInstructions = buildTaskInstructions(run.task);
  if (taskInstructions) {
    parts.push(taskInstructions);
  }

  const userProfileInstructions = buildUserProfileInstructions(project?.userProfile);
  if (userProfileInstructions) {
    parts.push(userProfileInstructions);
  }

  const memoryInstructions = buildMemoryInstructions(project?.projectMemory);
  if (memoryInstructions) {
    parts.push(memoryInstructions);
  }

  parts.push(
    "Validation rules:\n"
    + "1. The task passes only if the result satisfies the assignment and project constraints.\n"
    + "2. If the result is in the wrong language or stack, return fail.\n"
    + "3. If something important is missing, return fail.\n"
    + "4. On fail, explain what must be redone in a compliant way.\n"
    + "5. On pass, confirm that the task is complete."
  );
  parts.push(
    "Reply in two parts.\n"
    + "First, write a short validation note for the user in the same language as the latest user request.\n"
    + "Then append this exact machine-readable block:\n"
    + "[VALIDATION_RESULT]\n"
    + "verdict: pass|fail\n"
    + "summary: one short sentence\n"
    + "next_stage: done|execution|blocked\n"
    + "current_step: one short sentence\n"
    + "expected_action: one short snake_case action\n"
    + "[/VALIDATION_RESULT]"
  );

  return parts.join("\n\n");
}

function parseValidationResultBlock(text) {
  const match = String(text || "").match(/\[VALIDATION_RESULT\]([\s\S]*?)\[\/VALIDATION_RESULT\]/m);
  if (!match) {
    return null;
  }

  const block = match[1];
  const verdict = cleanSingleLine(block.match(/verdict:\s*(.+)/i)?.[1] || "", 20).toLowerCase();
  const summary = cleanSingleLine(block.match(/summary:\s*(.+)/i)?.[1] || "", 220);
  const nextStage = cleanSingleLine(block.match(/next_stage:\s*(.+)/i)?.[1] || "", 40).toLowerCase();
  const currentStep = cleanSingleLine(block.match(/current_step:\s*(.+)/i)?.[1] || "", 180);
  const expectedAction = cleanSingleLine(block.match(/expected_action:\s*(.+)/i)?.[1] || "", 80);

  if (!["pass", "fail"].includes(verdict)) {
    return null;
  }

  if (!["done", "execution", "blocked"].includes(nextStage)) {
    return null;
  }

  return {
    verdict,
    summary,
    nextStage,
    currentStep,
    expectedAction,
  };
}

function stripValidationResultBlock(text) {
  return String(text || "")
    .replace(/\n?\[VALIDATION_RESULT\][\s\S]*?\[\/VALIDATION_RESULT\]\n?/gm, "\n")
    .trim();
}

function buildValidationAuditBlock(result) {
  if (!result) {
    return "";
  }

  return [
    "[VALIDATION_RESULT]",
    `verdict: ${cleanSingleLine(result.verdict || "fail", 20)}`,
    `summary: ${cleanSingleLine(result.summary || "Validation failed.", 220)}`,
    `next_stage: ${cleanSingleLine(result.nextStage || "execution", 40)}`,
    `current_step: ${cleanSingleLine(result.currentStep || "Rework is required.", 180)}`,
    `expected_action: ${cleanSingleLine(result.expectedAction || "fix_validation_issues", 80)}`,
    "[/VALIDATION_RESULT]",
  ].join("\n");
}

function normalizeValidationResult(result, fallbackSummary) {
  if (result) {
    return {
      verdict: result.verdict,
      summary: cleanSingleLine(result.summary || fallbackSummary || "", 220)
        || (result.verdict === "pass" ? "Validation passed." : "Validation failed."),
      nextStage: result.nextStage,
      currentStep: normalizeCurrentStep(
        result.currentStep,
        result.verdict === "pass"
          ? "Validation passed and the task is complete."
          : "Task must be corrected according to validation feedback."
      ),
      expectedAction: normalizeExpectedAction(
        result.expectedAction,
        result.verdict === "pass"
          ? "none"
          : result.nextStage === "blocked"
            ? "user_provide_missing_input"
            : "fix_validation_issues"
      ),
    };
  }

  return {
    verdict: "fail",
    summary: cleanSingleLine(fallbackSummary || "Validation failed.", 220) || "Validation failed.",
    nextStage: "execution",
    currentStep: "Task must be corrected according to validation feedback.",
    expectedAction: "fix_validation_issues",
  };
}

function shouldRunValidation(taskState, reply) {
  if (!reply || !String(reply).trim()) {
    return false;
  }

  if (replyLooksLikePlanOnly(reply)) {
    return false;
  }

  return ["execution", "validation", "done"].includes(taskState?.stage || "");
}

async function validateAssistantResult(run, project, messages, assistantReply) {
  const { provider, apiKey } = extractApiSettings(project);

  if (provider !== "openai") {
    throw new Error(`Unsupported API provider: ${provider}. Only openai is implemented right now.`);
  }

  if (!apiKey) {
    throw new Error("Project API key is not configured.");
  }

  const latestUserMessage = [...messages].reverse().find((item) => item.role === "user")?.contentText || run.task?.goal || "";
  const instructions = buildValidationInstructions(run, project);
  const validationInput = [
    {
      role: "user",
      content: [
        "Original assignment:",
        run.task?.goal || latestUserMessage || "n/a",
        "",
        "Latest user request:",
        latestUserMessage || "n/a",
        "",
        "Assistant result to validate:",
        assistantReply || "n/a",
      ].join("\n")
    }
  ];

  const rawValidationReply = await requestOpenAIResponse({
    model: run.model || project.defaultModel || "gpt-4.1-mini",
    apiKey,
    instructions,
    input: validationInput,
    maxOutputTokens: Math.min(run.maxTokens || project.defaultMaxTokens || 1200, 1600)
  });

  const parsedValidation = parseValidationResultBlock(rawValidationReply);
  const validationMessage = stripValidationResultBlock(rawValidationReply);
  const validationResult = normalizeValidationResult(
    parsedValidation,
    extractFirstUsefulLine(validationMessage) || "Validation failed."
  );

  return {
    validationMessage,
    validationResult,
    validationAuditText: extractTaggedBlock(rawValidationReply, "VALIDATION_RESULT") || buildValidationAuditBlock(validationResult),
    validationSource: parsedValidation ? "validator_model" : "validator_fallback",
  };
}

async function processRun(runId) {
  const run = await apiGet(`/runs/${runId}`);
  const project = await apiGet(`/projects/${run.projectId}`);
  if (run.task && (run.task.stage === "paused" || run.task.status === "paused" || run.task.pauseRequested)) {
    await apiPatch(`/runs/${runId}/status`, {
      status: "paused",
      workerPhase: "paused",
      errorText: "Run paused before execution because task is paused.",
    });
    return;
  }

  await apiPatch(`/runs/${runId}/status`, {
    status: "running",
    workerPhase: "running",
  });

  const messagesResponse = await apiGet(`/messages?branchId=${run.branchId}`);
  const messages = messagesResponse.items || [];
  const replyPayload = await generateAssistantReply(run, messages, project);
  const rawReply = replyPayload.rawReply;
  const parsedTaskState = parseTaskStateBlock(rawReply);
  const parsedTaskStepUpdate = parseTaskStepUpdateBlock(rawReply);
  const rawTaskStateBlock = extractTaggedBlock(rawReply, "TASK_STATE");
  const rawTaskStepUpdateBlock = extractTaggedBlock(rawReply, "TASK_STEP_UPDATE");
  const reply = stripTaskStateBlock(rawReply);
  const taskState = normalizeTaskState(parsedTaskState, reply);
  if (run.task?.stage === "planning" && taskState.stage !== "blocked" && replyLooksLikePlanOnly(reply)) {
    taskState.stage = "planning";
    taskState.expectedAction = "user_confirm_plan";
    taskState.currentStep = normalizeCurrentStep(
      taskState.currentStep,
      "Review the proposed plan and confirm before execution."
    );
  }
  const taskAuditSource = parsedTaskState ? "model" : "fallback";
  const taskStateAuditText = rawTaskStateBlock || buildTaskStateAuditBlock(taskState);
  const taskStepAuditText = [
    rawTaskStepUpdateBlock || buildTaskStepAuditBlock(parsedTaskStepUpdate),
    replyPayload.mcpAuditText || "",
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 4000);
  const validationNeeded = !!run.taskId && shouldRunValidation(taskState, reply);

  await apiPatch(`/runs/${run.id}/status`, {
    status: "running",
    workerPhase: "saving_audit",
  });
  await apiPatch(`/runs/${run.id}/audit`, {
    taskStateAuditText,
    taskStepAuditText,
    taskAuditSource,
  });

  if (run.taskId) {
    const latestTask = await apiGet(`/tasks/${run.taskId}`);
    if (latestTask && (latestTask.stage === "paused" || latestTask.status === "paused" || latestTask.pauseRequested)) {
      await apiPatch(`/runs/${run.id}/status`, {
        status: "paused",
        workerPhase: "paused",
        errorText: "Run paused after model response. Resume task to continue from saved context.",
      });
      return;
    }
  }

  await apiPatch(`/runs/${run.id}/status`, {
    status: "running",
    workerPhase: "posting_message",
  });
  await apiPost("/messages", {
    branchId: run.branchId,
    runId: run.id,
    role: "assistant",
    kind: "message",
    contentText: reply
  });

  let validationOutcome = null;
  if (validationNeeded) {
    let latestTaskBeforeValidation = await apiGet(`/tasks/${run.taskId}`);
    const planningStepBeforeValidation = Array.isArray(latestTaskBeforeValidation?.steps)
      ? latestTaskBeforeValidation.steps.find((step) => step.stage === "planning")
      : null;

    if (latestTaskBeforeValidation?.stage === "planning") {
      if (planningStepBeforeValidation?.id && planningStepBeforeValidation.status !== "done") {
        await apiPatch(`/task-steps/${planningStepBeforeValidation.id}`, {
          status: "done",
          outputText: "Planning completed automatically because the agent proceeded to execution and produced a concrete result.",
        });
      }

      await apiPatch(`/tasks/${run.taskId}`, {
        stage: "execution",
        status: "active",
        currentStep: "Execution result produced. Preparing validation.",
        expectedAction: "agent_execute",
        resultSummary: summarizeReply(reply),
      });

      latestTaskBeforeValidation = await apiGet(`/tasks/${run.taskId}`);
    }

    const executionStepBeforeValidation = Array.isArray(latestTaskBeforeValidation?.steps)
      ? latestTaskBeforeValidation.steps.find((step) => step.stage === "execution")
      : null;

    if (executionStepBeforeValidation?.id && executionStepBeforeValidation.status !== "done") {
      await apiPatch(`/task-steps/${executionStepBeforeValidation.id}`, {
        status: "done",
        outputText: summarizeReply(reply, 2000) || "Execution result produced and sent for validation.",
      });
    }

    await apiPatch(`/tasks/${run.taskId}`, {
      stage: "validation",
      status: "active",
      currentStep: "Validate the produced result against the task requirements and project constraints.",
      expectedAction: "agent_validate",
      resultSummary: summarizeReply(reply),
    });

    await apiPatch(`/runs/${run.id}/status`, {
      status: "running",
      workerPhase: "validating_result",
    });
    validationOutcome = await validateAssistantResult(run, project, messages, reply);

    await apiPatch(`/runs/${run.id}/status`, {
      status: "running",
      workerPhase: "posting_validation",
    });
    await apiPost("/messages", {
      branchId: run.branchId,
      runId: run.id,
      role: "assistant",
      kind: "validation",
      contentText: validationOutcome.validationMessage || (
        validationOutcome.validationResult.verdict === "pass"
          ? "Validation passed."
          : "Validation failed."
      )
    });

    await apiPatch(`/runs/${run.id}/audit`, {
      taskStateAuditText,
      taskStepAuditText: `${taskStepAuditText}\n\n${validationOutcome.validationAuditText}`.trim().slice(0, 4000),
      taskAuditSource: `${taskAuditSource}+${validationOutcome.validationSource}`.slice(0, 80),
    });
  }

  if (run.taskId) {
    await apiPatch(`/runs/${run.id}/status`, {
      status: "running",
      workerPhase: "updating_task",
    });
    await applyTaskStepUpdate(run.task, parsedTaskStepUpdate, reply);
    if (validationOutcome) {
      const latestTask = await apiGet(`/tasks/${run.taskId}`);
      const validationStep = Array.isArray(latestTask?.steps)
        ? latestTask.steps.find((step) => step.stage === "validation")
        : null;

      if (validationStep?.id) {
        await apiPatch(`/task-steps/${validationStep.id}`, {
          status: validationOutcome.validationResult.verdict === "pass"
            ? "done"
            : validationOutcome.validationResult.nextStage === "blocked"
              ? "blocked"
              : "failed",
          outputText: summarizeReply(
            validationOutcome.validationMessage || validationOutcome.validationResult.summary,
            2000
          ),
        });
      }

      await apiPatch(`/tasks/${run.taskId}`, {
        stage: validationOutcome.validationResult.verdict === "pass"
          ? "done"
          : validationOutcome.validationResult.nextStage,
        status: validationOutcome.validationResult.verdict === "pass"
          ? "done"
          : validationOutcome.validationResult.nextStage === "blocked"
            ? "blocked"
            : "active",
        currentStep: validationOutcome.validationResult.currentStep,
        expectedAction: validationOutcome.validationResult.expectedAction,
        resultSummary: summarizeReply(
          `${validationOutcome.validationResult.verdict === "pass" ? "Validation passed" : "Validation failed"}: ${validationOutcome.validationResult.summary}`,
          1200
        ),
      });
    } else {
      await apiPatch(`/tasks/${run.taskId}`, {
        stage: taskState.stage,
        status: taskState.stage === "done"
          ? "done"
          : taskState.stage === "blocked"
            ? "blocked"
            : "active",
        currentStep: taskState.currentStep || deriveTaskStateHeuristics(reply).currentStep,
        expectedAction: taskState.expectedAction || deriveTaskStateHeuristics(reply).expectedAction,
        resultSummary: summarizeReply(reply),
      });
    }
  }

  await apiPatch(`/runs/${runId}/status`, {
    status: "completed",
    workerPhase: "completed",
  });
}

async function loop() {
  for (;;) {
    const result = await redis.brpop(runQueueName, 0);
    const payload = result?.[1];
    if (!payload) {
      continue;
    }

    let parsed;
    try {
      parsed = JSON.parse(payload);
      console.log(`worker received job: ${payload}`);
      await processRun(parsed.runId);
      console.log(`worker completed run: ${parsed.runId}`);
    } catch (error) {
      console.error("worker job failed", error);
      if (parsed?.runId) {
        try {
          await apiPatch(`/runs/${parsed.runId}/status`, {
            status: "failed",
            workerPhase: "failed",
            errorText: error.message
          });
        } catch (patchError) {
          console.error("worker failed to patch run status", patchError);
        }
      }
    }
  }
}

setInterval(() => {
  console.log("worker heartbeat");
}, intervalMs);

loop().catch((error) => {
  console.error("worker fatal error", error);
  process.exit(1);
});
