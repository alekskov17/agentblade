const Redis = require("ioredis");
const {
  callToolForProject,
  getAllMcpServers,
  getProjectMcpServers,
  listToolsForProject,
} = require("./mcp-runtime");
const { runAgentLoop } = require("./workflow-agent-loop");
const { runProjectAgent } = require("./agents-sdk-runtime");
const { resolveLaneDispatch } = require("./lane-dispatcher");
const { runLlmRouter } = require("./workflow-router");
const {
  isOpenAICompatibleProvider,
  resolveProjectLlmSettings,
} = require("./llm-provider");
const {
  buildWorkflowContextBlocks,
  findNodeByStage,
  resolveExecutionPlan,
} = require("./task-workflow-engine");
const {
  createWorkflowRuntime,
} = require("./workflow-runtime");
const {
  createWorkflowNodeHandlers,
} = require("./workflow-node-handlers");
const {
  createWorkflowTaskAdapter,
} = require("./workflow-task-adapter");
const {
  executeWorkflowRoute,
} = require("./workflow-route-executor");
const {
  executeWorkflowRun,
} = require("./workflow-runner");
const {
  syncTaskAfterRun,
} = require("./workflow-task-sync");
const {
  executeReplyLifecycle,
} = require("./workflow-reply-runner");
const {
  finalizeRunLifecycle,
  prepareTaskForValidation,
} = require("./workflow-run-coordinator");
const {
  executeDoneFinishPath,
  findWorkflowNodeByType,
} = require("./workflow-finish-helper");
const {
  createWorkerExecutionContext,
} = require("./worker-execution-context");
const { runRagIndexJob } = require("./rag-indexer");
const { internalApiHeaders } = require("./internal-api");
const { requestOllamaChat } = require("./ollama-client");

// ── Run activity (live status, stored in Redis, ephemeral) ───────────────────
function reportActivity(runId, message) {
  if (!runId) return;
  fetch(`${apiBaseUrl}/runs/${runId}/activity`, {
    method: "POST",
    headers: internalApiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ message }),
  }).catch(() => {});
}

// ── Prompt logging ────────────────────────────────────────────────────────────
function logPrompt(ctx, payload) {
  const body = {
    projectId: ctx.projectId || "",
    runId: ctx.runId || undefined,
    branchId: ctx.branchId || undefined,
    chatId: ctx.chatId || undefined,
    step: ctx.step || "unknown",
    model: payload.model || "",
    systemPrompt: payload.instructions || undefined,
    messagesJson: Array.isArray(payload.input) ? payload.input : [],
    response: payload.response || undefined,
    inputTokens: payload.inputTokens || undefined,
    outputTokens: payload.outputTokens || undefined,
    durationMs: payload.durationMs || undefined,
  };
  fetch(`${apiBaseUrl}/prompt-logs`, {
    method: "POST",
    headers: internalApiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  }).catch(() => {}); // fire-and-forget, never block the agent
}

const intervalMs = 15000;
const redisUrl = process.env.REDIS_URL || "redis://redis:6379";
const apiBaseUrl = process.env.API_BASE_URL || "http://api:4000/api";
const ragQueueName = process.env.RAG_QUEUE_NAME || "agent:rag:queue";
const runQueueName = process.env.RUN_QUEUE_NAME || "agent:runs:queue";
const openaiBaseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";

const redis = new Redis(redisUrl);
// Separate connection for non-blocking poll/scheduler commands — the main `redis`
// connection is occupied by BRPOP (blocks until a run arrives) so any other command
// queued behind it hangs forever.
const redisPoll = new Redis(redisUrl);

console.log("worker bootstrap started");
console.log(`redis: ${redisUrl}`);
console.log(`api: ${apiBaseUrl}`);
console.log(`openai: ${openaiBaseUrl}`);
console.log(`sandbox: ${process.env.SANDBOX_BASE_URL || "unset"}`);

const PORTAINER_TEMPLATE_VARIABLES = new Set([
  "STACK_NAME",
  "APP_DOMAIN",
  "MYSQL_DATABASE",
  "MYSQL_USER",
  "MYSQL_PASSWORD",
  "MYSQL_ROOT_PASSWORD",
  "TRAEFIK_NETWORK",
  "TRAEFIK_ENTRYPOINT",
  "TRAEFIK_CERTRESOLVER",
]);

function extractPortainerVariablesFromMessages(messages = []) {
  const variables = {};
  const userMessages = Array.isArray(messages)
    ? messages.filter((message) => message?.role === "user").slice(-3)
    : [];

  for (const message of userMessages) {
    const text = String(message.contentText || message.content || "").trim();
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim().replace(/^[-*]\s*/, "");
      if (!line) continue;

      const match = line.match(/^([A-Z][A-Z0-9_]{2,})\s*(?:=|:|\s+-\s+|\s+)\s*(.+)$/);
      if (!match) continue;

      const key = match[1].trim();
      const value = match[2].trim().replace(/^["']|["']$/g, "");
      if (PORTAINER_TEMPLATE_VARIABLES.has(key) && value) {
        variables[key] = value;
      }
    }
  }

  return variables;
}

function getLastUserMessageText(messages = []) {
  const userMessages = Array.isArray(messages)
    ? messages.filter((message) => message?.role === "user")
    : [];
  const last = userMessages[userMessages.length - 1];
  return String(last?.contentText || last?.content || "").trim();
}

function isExplicitDeployApproval(text) {
  const normalized = String(text || "").trim().toLowerCase();
  if (!normalized) return false;

  if (/\b(нет|не надо|не запускай|отмена|отмени|cancel|stop|reject)\b/.test(normalized)) {
    return false;
  }

  return [
    /^да$/,
    /^ок$/,
    /^ok$/,
    /^go$/,
    /^approve$/,
    /^подтверждаю$/,
    /^разрешаю$/,
    /^запускай$/,
    /^запусти$/,
    /^выполняй$/,
    /^выполни$/,
    /^делай$/,
    /\bподтверждаю\s+деплой\b/,
    /\bподтверждаю\s+развертывание\b/,
    /\bподтверждаю\s+разв[её]ртывание\b/,
    /\bразрешаю\s+деплой\b/,
    /\bразрешаю\s+развертывание\b/,
    /\bразрешаю\s+разв[её]ртывание\b/,
    /\bзапускай\s+деплой\b/,
    /\bзапусти\s+деплой\b/,
    /\bвыполни\s+деплой\b/,
    /\bapprove\s+deploy\b/,
    /\bapproved\s+deploy\b/,
    /\bconfirm\s+deploy\b/,
  ].some((pattern) => pattern.test(normalized));
}

function formatPortainerApprovalPlan(state = {}) {
  const variables = state.variablesJson && typeof state.variablesJson === "object" && !Array.isArray(state.variablesJson)
    ? state.variablesJson
    : {};
  const variableLines = Object.entries(variables)
    .filter(([key]) => !/PASSWORD/i.test(key))
    .map(([key, value]) => `- ${key}: ${value}`);
  const hiddenSecrets = Object.keys(variables).filter((key) => /PASSWORD/i.test(key));
  hiddenSecrets.forEach((key) => variableLines.push(`- ${key}: <hidden>`));

  return [
    "План деплоя Portainer готов к подтверждению.",
    "",
    `Шаблон: ${state.templateTitle || "unknown"}${state.templateId ? ` (templateId=${state.templateId})` : ""}`,
    `Окружение: ${state.environmentId || "unknown"}`,
    `Режим: ${state.mode || "unknown"}${state.swarmId ? `, swarmId=${state.swarmId}` : ""}`,
    `Стек: ${state.stackName || "unknown"}`,
    `Действие: ${state.update ? `обновить существующий stackId=${state.existingStackId}` : "создать новый стек"}`,
    state.requiredNetworks?.length
      ? `Внешние сети: ${state.requiredNetworks.join(", ")}`
      : "",
    "",
    variableLines.length ? "Переменные:" : "",
    ...variableLines,
    "",
    "Напишите подтверждение или правки. Примеры подтверждения: `да`, `делай`, `подтверждаю`, `запускай деплой`.",
  ].filter(Boolean).join("\n");
}

async function classifyDeployApprovalWithModel(project, run, text, context = {}) {
  const { provider, apiKey, baseUrl, generation } = extractApiSettings(project);
  if (!isOpenAICompatibleProvider(provider) || !apiKey) {
    return "UNCLEAR";
  }

  try {
    const output = await requestOpenAIResponse({
      model: run.model || project.defaultModel || "gpt-4.1-mini",
      provider,
      apiKey,
      baseUrl,
      generation,
      instructions: [
        "Classify the user's latest message for a deployment approval gate.",
        "Return exactly one word:",
        "APPROVE - user agrees to proceed with deployment.",
        "REJECT - user refuses, cancels, or says not to deploy.",
        "CORRECTION - user provides changes or new variable values instead of approval.",
        "UNCLEAR - ambiguous or unrelated.",
        "Do not explain.",
      ].join("\n"),
      input: [{
        role: "user",
        content: [{
          type: "input_text",
          text: [
            `Approval prompt: ${context.prompt || ""}`,
            `Expected action: ${context.expectedAction || ""}`,
            `User message: ${text}`,
          ].join("\n"),
        }],
      }],
      maxOutputTokens: 20,
      _logCtx: { projectId: project.id, runId: run.id, branchId: run.branchId, chatId: run.chatId, step: "deploy_approval_classifier" },
    });
    const verdict = String(output || "").trim().toUpperCase().match(/APPROVE|REJECT|CORRECTION|UNCLEAR/)?.[0];
    return verdict || "UNCLEAR";
  } catch (error) {
    console.warn("[approval_classifier] failed: %s", error.message);
    return "UNCLEAR";
  }
}

// ── Poll condition evaluation ─────────────────────────────────────────────────
// Evaluates structured condition against a MCP tool result object.
// toolResult: raw parsed JSON from MCP tool response text
// condition: { type, path, filter?, value?, minCount? }
function evaluatePollCondition(toolResult, condition) {
  if (!condition || typeof condition !== "object") return false;
  const type = condition.type;

  function readPath(obj, path) {
    return String(path || "").split(".").filter(Boolean).reduce((cur, k) => {
      if (cur == null) return undefined;
      // support array index: containers[0]
      const match = k.match(/^(.+)\[(\d+)\]$/);
      if (match) return Array.isArray(cur[match[1]]) ? cur[match[1]][Number(match[2])] : undefined;
      return cur[k];
    }, obj);
  }

  if (type === "array_min_count") {
    const arr = readPath(toolResult, condition.path);
    if (!Array.isArray(arr)) return false;
    const filter = condition.filter && typeof condition.filter === "object" ? condition.filter : null;
    const matches = filter
      ? arr.filter((item) =>
          Object.entries(filter).every(([k, v]) => {
            const val = item[k];
            if (Array.isArray(val)) return val.some((x) => String(x).includes(String(v)));
            return String(val) === String(v);
          })
        )
      : arr;
    return matches.length >= (condition.minCount || 1);
  }

  if (type === "field_equals") {
    return String(readPath(toolResult, condition.path)) === String(condition.value ?? "");
  }

  if (type === "field_not_empty") {
    const v = readPath(toolResult, condition.path);
    return v != null && v !== "" && v !== false;
  }

  return false;
}

// Parses the MCP tool result text into an object for condition evaluation.
function parsePollToolResult(resultSummary) {
  try {
    const text = String(resultSummary || "");
    // Try to extract JSON from the result text
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) return JSON.parse(jsonMatch[0]);
    return {};
  } catch {
    return {};
  }
}

// ── LLM judge for wait_condition ─────────────────────────────────────────────
// Returns { verdict: "READY" | "NOT_READY" | "FAILED", reason: string }
async function askLlmPollJudge({ project, pollResultText, stateJson, checkPrompt, model }) {
  const { provider, apiKey, baseUrl, generation } = extractApiSettings(project);
  if (!isOpenAICompatibleProvider(provider)) {
    throw new Error(`askLlmPollJudge: unsupported provider "${provider}"`);
  }

  const stateSnippet = stateJson && Object.keys(stateJson).length
    ? `\nКонтекст из предыдущих шагов:\n${JSON.stringify(stateJson, null, 2).slice(0, 1500)}`
    : "";

  const instructions = [
    "Ты — проверяющий агент. Тебе дают результат опроса инструмента мониторинга и задачу проверки.",
    "Твоя задача: определить статус операции и ответить ОДНИМ из трёх слов (без лишнего текста):",
    "  READY     — операция завершена успешно, можно продолжать",
    "  NOT_READY — операция ещё выполняется, нужно подождать",
    "  FAILED    — операция завершилась с ошибкой",
    "",
    "Формат ответа: первая строка — одно из: READY / NOT_READY / FAILED.",
    "Вторая строка (опционально) — краткое объяснение на русском.",
  ].join("\n");

  const input = [
    `Задача проверки: ${checkPrompt}`,
    stateSnippet,
    `\nРезультат опроса:\n${String(pollResultText || "").slice(0, 3000)}`,
  ].join("\n");

  const output = await requestOpenAIResponse({
    model: model || "gpt-4.1-mini",
    provider,
    apiKey,
    baseUrl,
    generation,
    instructions,
    input,
    maxOutputTokens: 128,
  });

  const firstLine = output.split("\n")[0].trim().toUpperCase();
  const reason = output.split("\n").slice(1).join(" ").trim();

  if (firstLine === "READY")     return { verdict: "READY",     reason };
  if (firstLine === "FAILED")    return { verdict: "FAILED",    reason };
  return { verdict: "NOT_READY", reason };
}

// ── Redis poll queue keys ─────────────────────────────────────────────────────
const POLL_QUEUE_KEY = "agent:poll:due"; // sorted set: (runId, score=dueAtMs)
const POLL_STATE_TTL = 3600; // 1 hour TTL for poll state

async function apiGet(path) {
  const response = await fetch(`${apiBaseUrl}${path}`, { headers: internalApiHeaders() });
  if (!response.ok) {
    throw new Error(`GET ${path} failed with ${response.status}`);
  }
  return response.json();
}

async function apiPost(path, body) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "POST",
    headers: internalApiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`POST ${path} failed with ${response.status}: ${text.slice(0, 300)}`);
  }
  return response.json();
}

async function apiPatch(path, body) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "PATCH",
    headers: internalApiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    throw new Error(`PATCH ${path} failed with ${response.status}`);
  }
  return response.json();
}

async function executeWorkflowTail(runtime, params) {
  if (!runtime?.isEnabled()) {
    return {
      appliedStage: "",
      finishedNodeKey: "",
    };
  }

  const {
    startNodeKey,
    fromNodeKey,
    sharedState,
    taskPatchesByStage,
    replySummary,
  } = params;
  const routeResult = await executeWorkflowRoute({
    runtime,
    startNodeKey,
    initialContext: {
      ...sharedState,
      fromNodeKey,
      appliedStage: "",
      replySummary,
    },
    maxSteps: 8,
    routeHandlers: {
      condition: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const conditionResult = await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              state: context,
            },
            outputJson: {
              decision: defaultNextNodeKey || "none",
            },
            fromNodeKey: previousNodeKey,
            nextNodeKey: defaultNextNodeKey,
            stateJson: {
              ...sharedState,
              ...context,
            },
          },
        }]);

        return {
          nextNodeKey: conditionResult[0]?.result?.nextNodeKey || defaultNextNodeKey,
          contextPatch: {},
          stop: false,
        };
      },
      set_task_state: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const nodeStage = String(node.stage || "").trim().toLowerCase();
        const taskPatch = taskPatchesByStage?.[nodeStage] || null;
        await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              targetStage: nodeStage || "active",
              taskId: routeRuntime.state.taskId,
            },
            outputJson: {
              result: `task_updated_for_${nodeStage || "state"}`,
              replySummary: context.replySummary || replySummary,
            },
            fromNodeKey: previousNodeKey,
            nextNodeKey: defaultNextNodeKey,
            taskPatch,
            stateJson: {
              ...sharedState,
              ...context,
              taskStage: nodeStage || context.taskStage || "",
            },
          },
        }]);

        return {
          nextNodeKey: defaultNextNodeKey,
          contextPatch: {
            appliedStage: nodeStage || context.appliedStage || "",
            taskStage: nodeStage || context.taskStage || "",
          },
          stop: false,
        };
      },
      finish: async ({ runtime: routeRuntime, node, context, previousNodeKey }) => {
        await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              finalTaskStage: context.taskStage || context.appliedStage || "",
              runStatus: "completed",
            },
            outputJson: {
              finalTaskStage: context.taskStage || context.appliedStage || "",
              resultSummary: context.replySummary || replySummary,
            },
            fromNodeKey: previousNodeKey,
            nextNodeKey: node.key,
            stateJson: {
              ...sharedState,
              ...context,
              taskStage: context.taskStage || context.appliedStage || "",
            },
          },
        }]);

        return {
          nextNodeKey: node.key,
          contextPatch: {},
          stop: true,
        };
      },
    },
  });

  return {
    appliedStage: routeResult.context.appliedStage || "",
    finishedNodeKey: routeResult.lastNodeKey || "",
  };
}

async function executeWorkflowPrelude(runtime, params) {
  if (!runtime?.isEnabled()) {
    return {
      promptNodeKey: "",
      startNodeKey: "",
    };
  }

  const {
    run,
    taskState,
    reply,
    validationNeeded,
    messages,
    project: preludeProject,
  } = params;
  // project may not be passed from older call sites — load lazily only when needed
  let project = preludeProject || null;
  async function getProject() {
    if (!project) project = await apiGet(`/projects/${run.projectId}`);
    return project;
  }
  const startNodeKey = runtime.executionPlan.startNodeKey;

  // ── Resume after wait_condition or user_input ────────────────────────────
  // wait_condition stores resume under run:{runId}:resume (re-enqueued same run).
  // user_input stores under task:{taskId}:workflow_resume (next run for same task).
  let resumeContext = null;
  if (run.id) {
    const rawResume = await redis.get(`run:${run.id}:resume`).catch(() => null);
    if (rawResume) {
      try {
        resumeContext = JSON.parse(rawResume);
        await redis.del(`run:${run.id}:resume`);
        console.log("[prelude] resuming from node %s after wait_condition", resumeContext.resumeFromNodeKey);
        if (runtime.state.execution?.id && resumeContext.stateJson) {
          await runtime.patchExecution({ stateJson: resumeContext.stateJson }).catch(() => {});
        }
      } catch {
        resumeContext = null;
      }
    }
  }
  if (!resumeContext && run.taskId) {
    const rawTaskResume = await redis.get(`task:${run.taskId}:workflow_resume`).catch(() => null);
    if (rawTaskResume) {
      try {
        const parsedResumeContext = JSON.parse(rawTaskResume);
        const expectedResumeAction = String(parsedResumeContext?.stateJson?.userInputRequest?.expectedAction || "").trim();
        const lastUserMessageText = getLastUserMessageText(messages || []);
        const requiresExplicitDeployApproval = expectedResumeAction === "approve_deploy_plan";
        let hasExplicitDeployApproval = isExplicitDeployApproval(lastUserMessageText);
        if (requiresExplicitDeployApproval && !hasExplicitDeployApproval) {
          const approvalVerdict = await classifyDeployApprovalWithModel(await getProject(), run, lastUserMessageText, {
            prompt: parsedResumeContext?.stateJson?.userInputRequest?.prompt || "",
            expectedAction: expectedResumeAction,
          });
          hasExplicitDeployApproval = approvalVerdict === "APPROVE";
          if (approvalVerdict === "CORRECTION") {
            parsedResumeContext.resumeFromNodeKey = startNodeKey;
          }
        }

        if (requiresExplicitDeployApproval && !hasExplicitDeployApproval) {
          await redis.del(`task:${run.taskId}:workflow_resume`);
          console.log("[prelude] deploy approval not explicit; ignoring saved resume for taskId=%s", run.taskId);
          resumeContext = null;
        } else {
          resumeContext = parsedResumeContext;
          await redis.del(`task:${run.taskId}:workflow_resume`);
        }
        if (!resumeContext) {
          throw new Error("Saved user_input resume was ignored because deploy approval was not explicit.");
        }
        console.log("[prelude] resuming from node %s after user_input (taskId=%s)", resumeContext.resumeFromNodeKey, run.taskId);
        // Immediately unblock the task so the UI reflects that confirmation was received
        await apiPatch(`/tasks/${run.taskId}`, {
          stage: "execution",
          status: "active",
          expectedAction: "",
          currentStep: "Подтверждение получено, продолжаем выполнение…",
        }).catch(() => {});
        if (runtime.state.execution?.id && resumeContext.stateJson) {
          await runtime.patchExecution({ stateJson: resumeContext.stateJson }).catch(() => {});
        }
      } catch {
        resumeContext = null;
      }
    }
  }

  const effectiveStartNodeKey = resumeContext?.resumeFromNodeKey || startNodeKey;

  const routeResult = await executeWorkflowRoute({
    runtime,
    startNodeKey: effectiveStartNodeKey,
    initialContext: {
      startNodeKey: effectiveStartNodeKey,
      taskStage: run.task?.stage || "planning",
      expectedAction: run.task?.expectedAction || "",
      taskTitle: run.task?.title || "",
      replySummary: summarizeReply(reply, 800),
      normalizedTaskState: taskState,
      validationNeeded,
    },
    maxSteps: 10,
    routeHandlers: {
      start: async ({ runtime: routeRuntime, node, context, defaultNextNodeKey }) => {
        await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              stage: context.taskStage,
              expectedAction: context.expectedAction,
            },
            outputJson: {
              result: "entered_workflow_runtime",
              nextNodeKey: defaultNextNodeKey || null,
            },
            nextNodeKey: defaultNextNodeKey || null,
            stateJson: {
              startNodeKey: node.key,
            },
          },
        }]);

        return {
          nextNodeKey: defaultNextNodeKey,
          contextPatch: {},
          stop: false,
        };
      },
      set_task_state: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const nodeStage = String(config.taskStage || node.stage || "").trim().toLowerCase();
        const taskPatch = {
          ...(config.taskStage ? { stage: String(config.taskStage).trim() } : {}),
          ...(config.taskStatus ? { status: String(config.taskStatus).trim() } : {}),
          ...(config.currentStep ? { currentStep: String(config.currentStep).trim() } : {}),
          ...(config.expectedAction ? { expectedAction: String(config.expectedAction).trim() } : {}),
        };
        const portainerState = context.portainerDeployState
          || routeRuntime.state.stateJson?.portainerDeployState
          || null;
        const isPortainerBlocked = node.key === "preflight_blocked" || node.key === "deploy_blocked";

        await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              targetStage: nodeStage || "blocked",
              taskId: routeRuntime.state.taskId,
            },
            outputJson: {
              result: `task_updated_for_${nodeStage || "state"}`,
              portainerDeployState: portainerState,
            },
            fromNodeKey: previousNodeKey,
            nextNodeKey: defaultNextNodeKey || null,
            taskPatch,
            stateJson: {
              ...routeRuntime.state.stateJson,
              ...context,
              taskStage: nodeStage || context.taskStage || "",
            },
          },
        }]);

        return {
          nextNodeKey: defaultNextNodeKey || null,
          contextPatch: {
            taskStage: nodeStage || context.taskStage || "",
            ...(isPortainerBlocked
              ? {
                  workflowBlocked: true,
                  workflowBlockedNodeKey: node.key,
                  workflowBlockedReason: config.currentStep || "Workflow blocked.",
                  portainerDeployState: portainerState,
                }
              : {}),
          },
          stop: false,
        };
      },
      finish: async ({ runtime: routeRuntime, node, context, previousNodeKey }) => {
        await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              finalTaskStage: context.taskStage || "",
              runStatus: context.workflowBlocked ? "paused" : "completed",
            },
            outputJson: {
              finalTaskStage: context.taskStage || "",
              workflowBlocked: context.workflowBlocked === true,
            },
            fromNodeKey: previousNodeKey,
            nextNodeKey: null,
            stateJson: {
              ...routeRuntime.state.stateJson,
              ...context,
            },
          },
        }]);

        await routeRuntime.finish({
          finalTaskStage: context.taskStage || "",
          workflowBlocked: context.workflowBlocked === true,
        }, {
          status: "completed",
          currentNodeKey: node.key,
          stateJson: {
            ...routeRuntime.state.stateJson,
            ...context,
          },
          waitingReason: "",
        }).catch(() => {});

        return {
          nextNodeKey: null,
          contextPatch: {},
          stop: true,
        };
      },
      portainer_template_preflight: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const messageVariables = extractPortainerVariablesFromMessages(messages || []);
        const effectiveConfig = {
          ...config,
          variablesJson: {
            ...(config.variablesJson && typeof config.variablesJson === "object" && !Array.isArray(config.variablesJson)
              ? config.variablesJson
              : {}),
            ...messageVariables,
          },
          ...(messageVariables.STACK_NAME ? { stackName: messageVariables.STACK_NAME } : {}),
        };
        const storeAs = String(config.storeAs || "portainerDeployState").trim() || "portainerDeployState";
        const pathResult = await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              taskStage: context.taskStage,
              taskTitle: context.taskTitle,
            },
            fromNodeKey: previousNodeKey,
            stateJson: {
              ...routeRuntime.state.stateJson,
              ...context,
            },
            config: effectiveConfig,
          },
        }]);
        const storedResult = routeRuntime.state.stateJson?.[storeAs] || null;
        const nextNodeKey = pathResult[0]?.result?.nextNodeKey || defaultNextNodeKey || null;

        return {
          nextNodeKey,
          contextPatch: {
            [storeAs]: storedResult,
            portainerPreflightOk: storedResult?.canDeploy === true,
          },
          stop: !nextNodeKey || runtime.getNodeByKey(nextNodeKey)?.type === "llm_prompt",
        };
      },
      portainer_deploy_template: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const storeAs = String(config.storeAs || "portainerDeployResult").trim() || "portainerDeployResult";
        const pathResult = await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              taskStage: context.taskStage,
              taskTitle: context.taskTitle,
            },
            fromNodeKey: previousNodeKey,
            stateJson: {
              ...routeRuntime.state.stateJson,
              ...context,
            },
          },
        }]);
        const storedResult = routeRuntime.state.stateJson?.[storeAs] || null;
        const nextNodeKey = pathResult[0]?.result?.nextNodeKey || defaultNextNodeKey || null;

        return {
          nextNodeKey,
          contextPatch: {
            [storeAs]: storedResult,
            portainerDeployOk: storedResult?.ok === true,
          },
          stop: !nextNodeKey || runtime.getNodeByKey(nextNodeKey)?.type === "llm_prompt",
        };
      },
      portainer_deploy_verify: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const storeAs = String(config.storeAs || "portainerDeployVerification").trim() || "portainerDeployVerification";
        const pathResult = await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              taskStage: context.taskStage,
              taskTitle: context.taskTitle,
            },
            fromNodeKey: previousNodeKey,
            stateJson: {
              ...routeRuntime.state.stateJson,
              ...context,
            },
          },
        }]);
        const storedResult = routeRuntime.state.stateJson?.[storeAs] || null;
        const nextNodeKey = pathResult[0]?.result?.nextNodeKey || defaultNextNodeKey || null;

        return {
          nextNodeKey,
          contextPatch: {
            [storeAs]: storedResult,
            portainerVerifyOk: storedResult?.ok === true,
          },
          stop: !nextNodeKey || runtime.getNodeByKey(nextNodeKey)?.type === "llm_prompt",
        };
      },
      llm_router: async ({ runtime: routeRuntime, node, context, previousNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const routerResult = await routeRuntime.executeRouterNode(node, {
          inputJson: {
            taskStage: context.taskStage,
            taskTitle: context.taskTitle,
            expectedAction: context.expectedAction,
          },
          stateJson: routeRuntime.state.stateJson,
          messages: messages || [],
          config,
        });

        const nodeExecution = await routeRuntime.enterNode(node, {
          taskStage: context.taskStage,
        }, { fromNodeKey: previousNodeKey });
        const laneDispatch = resolveLaneDispatch({
          lane: routerResult.chosenEdgeKey,
          run,
          task: run.task,
          messages: messages || [],
          workflow: { state: routeRuntime.state.stateJson },
          routingDecision: {
            edgeKey: routerResult.chosenEdgeKey,
            reasoning: routerResult.reasoning,
          },
        });
        const decompositionPlan = laneDispatch.decompositionPlan && typeof laneDispatch.decompositionPlan === "object"
          ? laneDispatch.decompositionPlan
          : { strategy: "single_lane", reason: "", tasks: [] };

        await routeRuntime.completeNode(nodeExecution, node, {
          chosenEdgeKey: routerResult.chosenEdgeKey,
          reasoning: routerResult.reasoning,
          executionStrategy: laneDispatch.executionStrategy || "single_lane",
          decompositionPlan,
        }, {
          nextNodeKey: routerResult.resolvedNextKey || null,
          stateJson: {
            ...routeRuntime.state.stateJson,
            [routerResult.storeAs]: {
              edgeKey: routerResult.chosenEdgeKey,
              reasoning: routerResult.reasoning,
            },
            decompositionPlan,
            executionStrategy: laneDispatch.executionStrategy || "single_lane",
            compoundTask: laneDispatch.compoundTask || { isCompound: false, operations: [] },
          },
        });

        return {
          nextNodeKey: routerResult.resolvedNextKey || null,
          contextPatch: {
            routerDecision: routerResult.chosenEdgeKey,
            routingDecision: {
              edgeKey: routerResult.chosenEdgeKey,
              reasoning: routerResult.reasoning,
            },
            decompositionPlan,
            executionStrategy: laneDispatch.executionStrategy || "single_lane",
            compoundTask: laneDispatch.compoundTask || { isCompound: false, operations: [] },
          },
          stop: false,
        };
      },
      agent_loop: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};

        // If the next node is user_input, tell the agent NOT to ask for confirmation —
        // user_input is the official pause point. Without this, the agent writes
        // "please confirm" in chat AND user_input shows another "waiting" prompt,
        // causing the user to feel they need to confirm twice.
        const nextNodeType = runtime.getNodeByKey(defaultNextNodeKey)?.type;
        const effectiveConfig = nextNodeType === "user_input"
          ? {
              ...config,
              systemPrompt: (config.systemPrompt || "")
                + "\n\n⚠️ ВАЖНО: НЕ просите пользователя подтвердить план и НЕ задавайте вопросов."
                + " Просто выведи готовый план. Система автоматически запросит подтверждение на следующем шаге."
                + "\n⚠️ ВАЖНО: Это только фаза планирования/preflight."
                + " НЕ создавайте и НЕ изменяйте файлы."
                + " НЕ вызывайте filesystem/write_file."
                + " НЕ запускайте деплой, стек, контейнеры или иные изменяющие операции."
                + " Разрешены только чтение, проверки окружения и сбор данных для плана.",
            }
          : config;

        const loopResult = await routeRuntime.executeAgentLoopNode(node, {
          inputJson: {
            taskStage: context.taskStage,
            taskTitle: context.taskTitle,
          },
          stateJson: routeRuntime.state.stateJson,
          config: effectiveConfig,
          messages: messages || [],
        });

        const storeAs = String(config.storeAs || "agentLoopResult").trim() || "agentLoopResult";
        const nodeExecution = await routeRuntime.enterNode(node, {}, { fromNodeKey: previousNodeKey });
        const failedToolCalls = Array.isArray(loopResult.toolCallLog)
          ? loopResult.toolCallLog.filter((item) => !item?.ok)
          : [];
        const successfulToolCalls = Array.isArray(loopResult.toolCallLog)
          ? loopResult.toolCallLog.filter((item) => item?.ok)
          : [];
        const requiresExecutionEvidence = String(node?.stage || "").trim() === "execution";
        const canAdvanceToUserInput = nextNodeType === "user_input"
          && failedToolCalls.length === 0
          && String(loopResult.finalText || "").trim().length > 0
          && ["max_iterations", "no_tool_call_streak"].includes(String(loopResult.exitReason || "").trim());
        const missingExecutionEvidence = requiresExecutionEvidence && successfulToolCalls.length === 0;

        if (missingExecutionEvidence) {
          const failureSummary = [
            "Задача не выполнена: execution-этап workflow завершился без реальных вызовов MCP-инструментов.",
            "Модель перевела задачу в исполнение, но не выполнила ни одного успешного tool call для подготовки, деплоя или проверки.",
            "Скорректируйте workflow/prompt так, чтобы execution node делал реальные MCP-действия, затем запустите продолжение.",
          ].join("\n");

          if (run?.task?.id) {
            await apiPatch(`/tasks/${run.task.id}`, {
              stage: "blocked",
              status: "active",
              expectedAction: "fix_workflow_execution",
              currentStep: "Execution node produced no MCP actions.",
            }).catch(() => {});
          }

          await routeRuntime.completeNode(nodeExecution, node, {
            finalText: failureSummary,
            iterations: loopResult.iterations,
            toolCallCount: loopResult.toolCallLog?.length || 0,
            exitReason: loopResult.exitReason || "missing_execution_evidence",
          }, {
            status: "failed",
            nextNodeKey: null,
            errorText: failureSummary,
            stateJson: mergeDecompositionExecutionState({
              ...routeRuntime.state.stateJson,
              [storeAs]: loopResult,
            }, loopResult),
          });
          await routeRuntime.finish({ error: failureSummary }, {
            status: "failed",
            currentNodeKey: node.key,
            errorText: failureSummary,
            stateJson: mergeDecompositionExecutionState({
              ...routeRuntime.state.stateJson,
              [storeAs]: loopResult,
            }, loopResult),
          }).catch(() => {});

          return {
            nextNodeKey: null,
            contextPatch: {
              agentLoopResult: failureSummary,
              agentLoopFailed: true,
              promptNodeKey: null,
            },
            stop: true,
          };
        }

        // ── Agent loop failed — block task and surface error to user ────────
        if (!loopResult.succeeded && loopResult.failureSummary && !canAdvanceToUserInput) {
          console.log("[agent_loop prelude] loop failed: %s", loopResult.exitReason);

          // Mark task as blocked with failure details
          if (run?.task?.id) {
            await apiPatch(`/tasks/${run.task.id}`, {
              stage: "blocked",
              status: "active",
              expectedAction: "user_fix_and_retry",
              currentStep: loopResult.failureSummary.split("\n")[0] || "Agent loop failed.",
            }).catch(() => {});
          }

          await routeRuntime.completeNode(nodeExecution, node, {
            finalText: loopResult.failureSummary,
            iterations: loopResult.iterations,
            toolCallCount: loopResult.toolCallLog?.length || 0,
            exitReason: loopResult.exitReason,
          }, {
            status: "failed",
            nextNodeKey: null,
            errorText: loopResult.failureSummary,
            stateJson: mergeDecompositionExecutionState({
              ...routeRuntime.state.stateJson,
              [storeAs]: loopResult,
            }, loopResult),
          });
          await routeRuntime.finish({ error: loopResult.failureSummary }, {
            status: "failed",
            currentNodeKey: node.key,
            errorText: loopResult.failureSummary,
            stateJson: mergeDecompositionExecutionState({
              ...routeRuntime.state.stateJson,
              [storeAs]: loopResult,
            }, loopResult),
          }).catch(() => {});

          return {
            nextNodeKey: null,
            contextPatch: {
              agentLoopResult: loopResult.failureSummary,
              agentLoopFailed: true,
              promptNodeKey: null,
            },
            stop: true,
          };
        }

        // ── Success path ─────────────────────────────────────────────────────
        const nextNodeKey = routeRuntime.resolveNextNodeKey(node.key, {
          ...routeRuntime.state.stateJson,
          [storeAs]: loopResult,
        });

        if (canAdvanceToUserInput) {
          console.log("[agent_loop prelude] accepting partial result and continuing to user_input from node %s", node.key);
        }

        await routeRuntime.completeNode(nodeExecution, node, {
          finalText: loopResult.finalText,
          iterations: loopResult.iterations,
          toolCallCount: loopResult.toolCallLog?.length || 0,
        }, {
          nextNodeKey: nextNodeKey || null,
          stateJson: mergeDecompositionExecutionState({
            ...routeRuntime.state.stateJson,
            [storeAs]: loopResult,
          }, loopResult),
        });

        return {
          nextNodeKey: nextNodeKey || null,
          contextPatch: {
            agentLoopResult: loopResult.finalText,
            agentLoopFailed: false,
            promptNodeKey: nextNodeKey || null,
          },
          stop: !nextNodeKey || runtime.getNodeByKey(nextNodeKey)?.type === "llm_prompt",
        };
      },
      wait_condition: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const { resolveNodeConfigTemplates } = require("./workflow-node-config");
        const templateState = {
          run: { id: run?.id || null, taskId: run?.taskId || null },
          workflow: { state: routeRuntime.state.stateJson },
        };

        const checkPrompt = String(config.checkPrompt || "").trim();
        const pollConfig = {
          server: String(config.poll?.server || ""),
          tool:   String(config.poll?.tool   || ""),
          args:   resolveNodeConfigTemplates(config.poll?.args || {}, templateState),
          intervalSeconds: Number(config.poll?.intervalSeconds || 30),
          timeoutSeconds:  Number(config.poll?.timeoutSeconds  || 600),
          // LLM judge mode (preferred)
          checkPrompt: checkPrompt || undefined,
          judgeModel:  String(config.judgeModel || "").trim() || undefined,
          // Legacy mechanical conditions (fallback)
          condition:     config.condition     || null,
          failCondition: config.failCondition || null,
        };

        if (!pollConfig.server || !pollConfig.tool) {
          throw new Error(`wait_condition node "${node.key}" requires poll.server and poll.tool`);
        }
        if (!pollConfig.checkPrompt && !pollConfig.condition) {
          throw new Error(`wait_condition node "${node.key}" requires either checkPrompt or condition`);
        }

        // ── Enter node in workflow history ─────────────────────────────────
        const nodeExecution = await routeRuntime.enterNode(node, {
          pollServer: pollConfig.server,
          pollTool:   pollConfig.tool,
        }, { fromNodeKey: previousNodeKey });

        // ── Call trigger tool (if configured) ────────────────────────────
        if (config.trigger?.server && config.trigger?.tool) {
          const resolvedTriggerArgs = resolveNodeConfigTemplates(config.trigger.args || {}, templateState);
          reportActivity(run.id, `⚙ Запускаю ${config.trigger.tool}...`);
          try {
            await callToolForProject(await getProject(), config.trigger.server, config.trigger.tool, resolvedTriggerArgs);
            console.log("[wait_condition] trigger %s/%s fired for run %s", config.trigger.server, config.trigger.tool, run.id);
          } catch (err) {
            console.error("[wait_condition] trigger failed: %s", err.message);
            // Do not abort — the operation may have started despite the error (e.g. timeout on our side)
          }
        }

        // ── Save poll state in Redis ──────────────────────────────────────
        const pollState = {
          runId:       run.id,
          projectId:   run.projectId,
          executionId: routeRuntime.state.execution?.id || null,
          nodeKey:     node.key,
          nodeExecutionId: nodeExecution?.id || null,
          nextNodeKey: defaultNextNodeKey || null,
          stateJson:   { ...routeRuntime.state.stateJson },
          pollConfig,
          startedAt:   Date.now(),
          attemptCount: 0,
        };
        await redis.set(`run:${run.id}:poll_state`, JSON.stringify(pollState), "EX", POLL_STATE_TTL);

        // Schedule first poll check
        const firstCheckAt = Date.now() + pollConfig.intervalSeconds * 1000;
        await redis.zadd(POLL_QUEUE_KEY, firstCheckAt, run.id);
        reportActivity(run.id, `⏳ Жду ${pollConfig.intervalSeconds}s перед первой проверкой...`);

        // ── Set run to waiting ────────────────────────────────────────────
        await apiPatch(`/runs/${run.id}/status`, {
          status: "running",
          workerPhase: "waiting_condition",
        });

        console.log("[wait_condition] run %s waiting at node %s, next check in %ds, resume → %s",
          run.id, node.key, pollConfig.intervalSeconds, defaultNextNodeKey);

        return {
          nextNodeKey: null,
          contextPatch: { waitingForCondition: node.key },
          stop: true,
          waiting: true,
        };
      },
      user_input: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const promptText = String(config.prompt || "User input is required to continue.").trim();
        const expectedAction = String(config.expectedAction || "user_input_required").trim() || "user_input_required";
        const portainerState = routeRuntime.state.stateJson?.portainerDeployState || context.portainerDeployState || {};
        const userFacingPrompt = expectedAction === "approve_deploy_plan"
          ? formatPortainerApprovalPlan(portainerState)
          : promptText;

        const nodeExecution = await routeRuntime.enterNode(node, { prompt: userFacingPrompt, expectedAction }, { fromNodeKey: previousNodeKey });

        // Update task to blocked so UI shows "waiting for input"
        if (run?.taskId) {
          await apiPatch(`/tasks/${run.taskId}`, {
            stage: "blocked",
            status: "active",
            expectedAction,
            currentStep: userFacingPrompt,
          }).catch(() => {});
        }

        await apiPost("/messages", {
          branchId: run.branchId,
          runId: run.id,
          role: "assistant",
          kind: "workflow_waiting",
          contentText: userFacingPrompt,
        }).catch(() => {});

        await routeRuntime.waitAtNode(nodeExecution, node, { prompt: userFacingPrompt, expectedAction }, {
          waitingReason: userFacingPrompt,
          stateJson: {
            ...routeRuntime.state.stateJson,
            userInputRequest: { prompt: userFacingPrompt, expectedAction },
          },
          resultJson: { waitingFor: "user_input", prompt: userFacingPrompt },
        }).catch(() => {});

        // Save resume context under task key — the NEXT run for this task will pick it up
        if (run?.taskId && defaultNextNodeKey) {
          const resumePayload = JSON.stringify({
            resumeFromNodeKey: defaultNextNodeKey,
            stateJson: { ...routeRuntime.state.stateJson, userInputRequest: { prompt: userFacingPrompt, expectedAction } },
          });
          await redis.set(`task:${run.taskId}:workflow_resume`, resumePayload, "EX", 86400).catch(() => {});
          console.log("[user_input] saved task resume: taskId=%s nextNode=%s", run.taskId, defaultNextNodeKey);
        }

        // Pause the run — finalize it so the queue is cleared
        await apiPatch(`/runs/${run.id}/status`, {
          status: "paused",
          workerPhase: "paused",
          errorText: `Ожидание ввода пользователя: ${userFacingPrompt}`,
        }).catch(() => {});

        return {
          nextNodeKey: null,
          contextPatch: { waitingForUserInput: node.key },
          stop: true,
          waiting: true,
        };
      },
      llm_prompt: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const continueInPrelude = config.continueInPrelude === true;
        await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              taskStage: context.taskStage,
              taskTitle: context.taskTitle,
              expectedAction: context.expectedAction,
            },
            outputJson: {
              replySummary: context.replySummary,
              stage: context.normalizedTaskState?.stage,
              expectedAction: context.normalizedTaskState?.expectedAction,
              validationNeeded: context.validationNeeded,
              prompt: config.prompt || "",
            },
            fromNodeKey: previousNodeKey,
            nextNodeKey: continueInPrelude ? (defaultNextNodeKey || null) : null,
            stateJson: {
              taskState: context.normalizedTaskState,
              validationNeeded: context.validationNeeded,
              ...(config.storeAs
                ? {
                    [String(config.storeAs).trim() || "llmPromptResult"]: {
                      ok: true,
                      prompt: config.prompt || "",
                      nextNodeKey: defaultNextNodeKey || null,
                    },
                  }
                : {}),
            },
          },
        }]);

        return {
          nextNodeKey: continueInPrelude ? (defaultNextNodeKey || null) : "",
          contextPatch: {
            promptNodeKey: continueInPrelude ? "" : node.key,
            ...(config.storeAs
              ? {
                  [String(config.storeAs).trim() || "llmPromptResult"]: {
                    ok: true,
                    nextNodeKey: defaultNextNodeKey || null,
                  },
                }
              : {}),
          },
          stop: !continueInPrelude,
        };
      },
    },
  });

  return {
    promptNodeKey: routeResult.context.promptNodeKey || "",
    startNodeKey: effectiveStartNodeKey,
    context: routeResult.context,
    waiting: routeResult.waiting || false,
  };
}

async function executeWorkflowValidationRoute(runtime, params) {
  if (!runtime?.isEnabled()) {
    return {
      validationNodeKey: "",
      executionNodeKey: "",
    };
  }

  const {
    run,
    taskState,
    reply,
    validationOutcome,
    fromNodeKey,
  } = params;
  const executionNode = runtime.getNodeForStage("execution");
  const validationStateNode = findWorkflowNodeByType(runtime.executionPlan, "set_task_state", "validation")
    || findWorkflowNodeByType(runtime.executionPlan, "set_task_state");
  const validationNode = runtime.getNodeForStage("validation");

  const startNodeKey = executionNode?.key || validationStateNode?.key || validationNode?.key || "";
  if (!startNodeKey) {
    return {
      validationNodeKey: "",
      executionNodeKey: "",
    };
  }

  const validationTaskPatch = {
    stage: "validation",
    status: "active",
    currentStep: "Validate the produced result against the task requirements and project constraints.",
    expectedAction: "agent_validate",
    resultSummary: summarizeReply(reply),
  };

  const routeResult = await executeWorkflowRoute({
    runtime,
    startNodeKey,
    initialContext: {
      fromNodeKey,
      taskStage: taskState.stage,
      replySummary: summarizeReply(reply, 800),
      validationOutcome,
      validationTaskPatch,
    },
    maxSteps: 6,
    routeHandlers: {
      llm_prompt: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              replySummary: context.replySummary,
              sourceStage: context.taskStage,
            },
            outputJson: String(node.stage || "").trim().toLowerCase() === "validation"
              ? {
                  verdict: context.validationOutcome.validationResult.verdict,
                  nextStage: context.validationOutcome.validationResult.nextStage,
                  summary: context.validationOutcome.validationResult.summary,
                }
              : {
                  result: "execution_result_prepared",
                  taskStage: "validation",
                  replySummary: context.replySummary,
                },
            fromNodeKey: previousNodeKey,
            nextNodeKey: defaultNextNodeKey || null,
            stateJson: String(node.stage || "").trim().toLowerCase() === "validation"
              ? {
                  validationResult: context.validationOutcome.validationResult,
                }
              : {
                  taskStage: "validation",
                },
          },
        }]);

        return {
          nextNodeKey: defaultNextNodeKey || "",
          contextPatch: String(node.stage || "").trim().toLowerCase() === "validation"
            ? { validationNodeKey: node.key }
            : { executionNodeKey: node.key, taskStage: "validation" },
          stop: String(node.stage || "").trim().toLowerCase() === "validation",
        };
      },
      set_task_state: async ({ runtime: routeRuntime, node, context, previousNodeKey, defaultNextNodeKey }) => {
        await routeRuntime.runPlannedPath([{
          node,
          payload: {
            inputJson: {
              targetStage: "validation",
              taskId: run.taskId,
            },
            outputJson: {
              result: "task_updated_for_validation",
            },
            fromNodeKey: previousNodeKey,
            nextNodeKey: defaultNextNodeKey || null,
            taskPatch: context.validationTaskPatch,
            stateJson: {
              taskStage: "validation",
            },
          },
        }]);

        return {
          nextNodeKey: defaultNextNodeKey || "",
          contextPatch: {
            taskStage: "validation",
          },
          stop: false,
        };
      },
    },
  });

  return {
    validationNodeKey: routeResult.context.validationNodeKey || "",
    executionNodeKey: routeResult.context.executionNodeKey || "",
  };
}

function extractApiSettings(project) {
  return resolveProjectLlmSettings(project);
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
  const executionPlan = options.executionPlan || null;
  const workflowGraph = executionPlan?.workflowGraph || null;
  const hasTask = Boolean(run?.taskId);
  const hasPlanNode = workflowGraph
    ? workflowGraph.nodes.some((n) => String(n.stage || "").trim() === "planning")
    : hasTask;
  // Tool catalog for non-system servers (passed from maybeExecuteMcpTool)
  const toolCatalog = Array.isArray(options.toolCatalog) ? options.toolCatalog : [];
  const apiSettings = project?.projectMemory?.preferencesJson?.apiSettings || {};
  const systemPromptMode = String(apiSettings.systemPromptMode || "full").trim().toLowerCase();

  if (systemPromptMode === "compact") {
    if (String(run.systemPromptSnapshot || "").trim()) {
      parts.push(String(run.systemPromptSnapshot).trim());
    } else {
      parts.push("You are a helpful project assistant. Answer the latest user request directly and concisely.");
    }
    if (extraContextBlocks.length) {
      parts.push(`Relevant context:\n${extraContextBlocks.join("\n\n")}`);
    }
    parts.push(
      "Give the user a normal text answer. Do not output TASK_STATE, TASK_STEP_UPDATE, workflow metadata, or planning status. "
      + "Do not claim that a file or external action was completed unless the provided tool context confirms it."
    );
    return parts.filter(Boolean).join("\n\n");
  }

  if (run.systemPromptSnapshot) {
    parts.push(run.systemPromptSnapshot);
  }

  if (run.workingMemoryBlockUsed) {
    parts.push(`## Working Memory\n${run.workingMemoryBlockUsed}`);
  }

  const taskInstructions = buildTaskInstructions(run.task);
  if (taskInstructions) {
    parts.push(`## Current Task\n${taskInstructions}`);
  }

  const userProfileInstructions = buildUserProfileInstructions(project?.userProfile);
  if (userProfileInstructions) {
    parts.push(`## User Profile\n${userProfileInstructions}`);
  }

  const memoryInstructions = buildMemoryInstructions(project?.projectMemory);
  if (memoryInstructions) {
    parts.push(`## Project Memory\n${memoryInstructions}`);
  }

  // Build non-system MCP servers section with full tool list
  const allEnabledServers = getAllMcpServers(project).filter((s) => s.enabled !== false);
  const nonSystemServers = allEnabledServers.filter(
    (s) => !["system-scheduled-jobs", "system-browser", "system-summary", "system-rag"].includes(s.name)
      && s.name !== "filesystem",
  );
  if (nonSystemServers.length) {
    const serverBlocks = nonSystemServers.map((s) => {
      const lines = [`### ${s.name}${s.sourceAdapterName ? ` (adapter: ${s.sourceAdapterName})` : ""}`];
      if (s.contextHint) lines.push(`Scope: ${String(s.contextHint).trim()}`);

      // List tools from catalog for this server
      const serverTools = toolCatalog.filter(
        (t) => t.serverName === s.name && t.toolName !== "__connection_error__",
      );
      if (serverTools.length) {
        lines.push("Available tools:");
        serverTools.forEach((t) => {
          const desc = String(t.description || "").split("\n")[0].trim().slice(0, 160);
          const schema = t.inputSchema || t.inputSchemaSummary || {};
          const required = Array.isArray(schema.required) ? schema.required : [];
          const props = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
          const paramStr = Object.entries(props).map(([k, v]) => {
            const req = required.includes(k) ? " (required)" : "";
            const d = String(v.description || v.type || "").slice(0, 80);
            return `      - ${k}${req}: ${d}`;
          }).join("\n");
          lines.push(`  - ${t.toolName}: ${desc}${paramStr ? `\n${paramStr}` : ""}`);
        });
      } else {
        lines.push("Tools: (loading — call the server to see available tools)");
      }
      return lines.join("\n");
    });
    parts.push(
      "## Project MCP Servers\n"
      + "These servers are available via the mcp_planner. When the user asks about available servers or tools, describe them from this section.\n\n"
      + serverBlocks.join("\n\n"),
    );
  }

  const mcpContextHints = allEnabledServers
    .filter((s) => s.contextHint && String(s.contextHint).trim())
    .map((s) => `- [${s.name}]: ${String(s.contextHint).trim()}`);
  if (mcpContextHints.length) {
    parts.push(`## MCP Server Constraints\nFollow these rules strictly when using the listed servers:\n${mcpContextHints.join("\n")}`);
  }

  if (extraContextBlocks.length) {
    parts.push(`## Context from MCP Tools\n${extraContextBlocks.join("\n\n")}`);
  }

  const nowIso = new Date().toISOString();
  const in5min = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const in1h = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  parts.push(
    "## Runtime Context\n"
    + "Use these exact values in tool arguments — do not guess or substitute:\n"
    + `- projectId: "${run.projectId}"\n`
    + `- chatId: "${run.chatId || ""}"\n`
    + `- branchId: "${run.branchId || ""}"\n`
    + `- current time (UTC): ${nowIso}\n`
    + `- 5 minutes from now: ${in5min}\n`
    + `- 1 hour from now: ${in1h}`
  );

  parts.push(
    "## Platform System MCP Servers\n"
    + "### filesystem\n"
    + "Read and write files in the project workspace.\n"
    + "Tools (use EXACTLY these names, never 'run' or 'execute'):\n"
    + "- write_file(path, content) — create or overwrite a file\n"
    + "- read_text_file(path) — read file as text\n"
    + "- list_directory(path) — list directory; use '.' for root\n"
    + "- directory_tree(path) — recursive listing\n"
    + "- create_directory(path) — create directory\n"
    + "- edit_file(path, edits) — targeted edits to existing file\n"
    + "- search_files(path, pattern) — find files by name pattern\n"
    + "- move_file(source, destination) — move or rename\n"
    + "\n"
    + "### system-browser\n"
    + "Headless Chrome for web access. Use when user asks to search the web, open a URL, or needs current information.\n"
    + "Tools:\n"
    + "- web_search(query, max_results?) — DuckDuckGo search, returns titles/URLs/snippets\n"
    + "- browser_open(url, wait_for?, max_chars?) — open URL and read full text\n"
    + "- browser_screenshot(url, full_page?) — take a screenshot\n"
    + "- browser_extract_links(url, filter?, max_links?) — extract links from a page\n"
    + "\n"
    + "### system-summary\n"
    + "Compress long context. Use when conversation is long or user asks to summarize.\n"
    + "Tools:\n"
    + `- summarize_messages(projectId="${run.projectId}", branchId, limit?, instructions?) — compress conversation history\n`
    + `- summarize_text(projectId="${run.projectId}", text, instructions?, maxTokens?) — compress any text\n`
    + "\n"
    + "### system-scheduled-jobs\n"
    + "Schedule agent runs. Use when user asks to run something on a schedule, at a time, or periodically.\n"
    + "Rules:\n"
    + "- Always confirm with user before creating or modifying a scheduled job.\n"
    + `- Use projectId "${run.projectId}", chatId "${run.chatId || ""}", branchId "${run.branchId || ""}" — never ask the user for these.\n`
    + "Tools:\n"
    + `- list_scheduled_jobs(projectId="${run.projectId}") — list existing jobs\n`
    + `- create_scheduled_job(projectId, name, kind="agent-run", scheduleJson, targetJson) — create job\n`
    + `  scheduleJson shapes: {"type":"once","runAt":"${in5min}"} | {"type":"interval","intervalMs":300000} | {"type":"cron","cron":"0 9 * * 1-5"}\n`
    + `  targetJson shape: {"type":"run","prompt":"<what to do>","chatId":"${run.chatId || ""}","branchId":"${run.branchId || ""}"}\n`
    + "- update_scheduled_job(id, status) — status: active|paused|cancelled\n"
    + "- delete_scheduled_job(id) — permanently delete"
  );

  parts.push(
    "## Tool Usage Rules\n"
    + "Before answering any request involving files, external data, containers, scheduled operations, or project environment actions — "
    + "check whether an available MCP tool can fulfil or improve the answer. If one exists, use it.\n"
    + "\n"
    + "Act without asking permission:\n"
    + "- If the user says 'save', 'write', 'create file' — call write_file immediately, do not ask.\n"
    + "- Do NOT say 'I will save...' without actually calling the tool in the same turn.\n"
    + "- If a tool call succeeded, confirm briefly. If not yet called, do not claim it was done.\n"
    + "\n"
    + "NEVER invent tool names. Only call tools listed in this prompt."
  );

  parts.push("Reply as the project assistant. Be concrete, helpful, and implementation-oriented.");

  parts.push(
    "## Instruction Priority\n"
    + "1. System and runtime instructions in this prompt\n"
    + "2. Non-negotiable project invariants and hard constraints\n"
    + "3. Project working rules and architecture constraints\n"
    + "4. Current task context\n"
    + "5. Latest user request\n"
    + "\n"
    + "If a user request conflicts with a project invariant or required stack/version, refuse the incompatible part and offer a compliant alternative. "
    + "Treat stack, language, framework, and runtime version restrictions from project memory as binding engineering constraints."
  );
  if (hasTask) {
    if (hasPlanNode) {
      parts.push(
        "Treat planning as a real state machine stage. When the request is new, first decide whether you already have enough information to execute. "
        + "If you need to outline the approach, list steps, ask clarifying questions, surface risks, or wait for user confirmation, keep stage=planning. "
        + "When the current task stage is planning, do not start implementation in this response. Produce the plan, show the intended execution path, and wait for explicit user confirmation. "
        + "For that waiting state use expected_action=user_confirm_plan. "
        + "Move to stage=execution only when you are actively implementing or continuing implementation. "
        + "Use stage=validation when execution is mostly complete and the next action is review, testing, or verification. "
        + "Use stage=done only when the task is actually finished."
      );
    } else {
      parts.push(
        "The active workflow has no planning stage. "
        + "Do NOT produce a plan, do NOT ask for confirmation, do NOT wait for user approval. "
        + "Execute the task directly in this response. "
        + "Use stage=execution when working on the task. "
        + "Use stage=done when the task is finished."
      );
    }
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
  }

  return parts.filter(Boolean).join("\n\n");
}

function summarizeJsonSchema(schema) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return "{}";
  }

  const required = Array.isArray(schema.required)
    ? schema.required.filter((item) => typeof item === "string").slice(0, 12)
    : [];

  // Pass full property details so the model knows exact types, enums, consts, and nested schemas.
  const properties = schema.properties && typeof schema.properties === "object"
    ? schema.properties
    : [];

  return JSON.stringify({
    type: schema.type || "object",
    properties,
    required,
  });
}

function messagesToPlannerText(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter((item) => item && item.role === "user")
    .map((item) => cleanSingleLine(item.contentText || item.content || "", 1200))
    .filter(Boolean)
    .join("\n");
}

function plannerHasRagTool(tools) {
  return (Array.isArray(tools) ? tools : []).some((tool) =>
    cleanSingleLine(tool?.serverName || "", 120) === "system-rag"
    && cleanSingleLine(tool?.toolName || "", 120) === "rag_search"
  );
}

function plannerLooksLikeExplicitWebRequest(text) {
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

function plannerLooksLikeRagFirstIntent(text) {
  const value = cleanSingleLine(text || "", 1200).toLowerCase();
  if (!value) {
    return false;
  }

  return (
    /\b(найди|найти|посмотри|смотри|проверь|проверить|поищи|поиск|search|find|look|check|inspect|show)\b/i.test(value)
    || /\b(где|что в файле|что в проекте|по проекту|по коду|в коде|в проекте|в документации)\b/i.test(value)
  );
}

function shouldPlannerForceRagFirst(messages, tools) {
  const preferences = this && this.projectPreferences ? this.projectPreferences : null;
  const text = messagesToPlannerText(messages);
  if (!plannerHasRagTool(tools)) {
    return false;
  }

  if (preferences && preferences.alwaysUseForChat === true) {
    return true;
  }

  if (!plannerLooksLikeRagFirstIntent(text)) {
    return false;
  }

  return !plannerLooksLikeExplicitWebRequest(text);
}

function buildMcpToolPlannerInstructions(run, project, tools, messages = []) {
  const nowIso = new Date().toISOString();
  const in5min = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const in1h = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const projectPreferences = (((project || {}).projectMemory || {}).preferencesJson || {}).ragSearch || {};
  const forceRagFirst = shouldPlannerForceRagFirst.call({ projectPreferences }, messages, tools);
  const parts = [
    "You are selecting whether an MCP tool must be used before answering the user.",
    "Choose at most one MCP tool call.",
    "Only choose a tool when it will materially improve the answer with external context or actions from the configured MCP server.",
    "If no tool is needed, return server: none and tool: none.",
    "CRITICAL: You MUST only choose tools that appear in the 'Available MCP tools' list below. "
    + "NEVER invent or guess tool names. If the exact tool you need is not listed, choose a listed alternative or return server: none.\n"
    + "MANDATORY tool usage rules — these override the default 'only when needed' guidance:\n"
    + "  - User asks to CREATE/WRITE/SAVE a file → MUST call write_file (server=filesystem). NEVER call 'run' or any other tool.\n"
    + "  - User asks to LIST files, folders, or directories → MUST call list_directory (server=filesystem). Never answer from memory.\n"
    + "  - User asks to READ a file's content → MUST call read_text_file (server=filesystem). Never guess the content.\n"
    + "  - User asks to SEARCH files → MUST call search_files (server=filesystem).\n"
    + (forceRagFirst
      ? "  - For this request, before any other lookup or analysis step, MUST call server=system-rag tool=rag_search. Only after that may later steps use filesystem, web, or other tools.\n"
      : "")
    + "  - User asks about scheduled jobs (list, what's scheduled) → MUST call list_scheduled_jobs.\n"
    + "  - User asks to SEARCH the internet, find current news/prices/events, or says 'найди в интернете'/'поищи'/'search the web' → MUST call web_search.\n"
    + "  - User gives a URL and asks to READ/OPEN it → MUST call browser_open.\n"
    + "  - User asks to DO something 'in N minutes', 'in N hours', 'at HH:MM', 'later', 'after a delay', or says 'schedule'/'запланируй'/'через N минут'/'через N часов' → MUST call create_scheduled_job. "
    + "The scheduled job must be CREATED NOW via the tool — do NOT just describe the plan or update task steps without calling it. The tool call IS the action.\n"
    + "  Violation: replying 'I planned it' or updating task steps without actually calling create_scheduled_job is wrong. Call the tool.",
    "Runtime context — use these EXACT values in tool arguments (do NOT substitute other values):\n"
    + `  projectId: "${run.projectId}"\n`
    + `  chatId: "${run.chatId || ""}"\n`
    + `  branchId: "${run.branchId || ""}"\n`
    + `  current time (UTC): ${nowIso}\n`
    + `  +5 minutes: ${in5min}\n`
    + `  +1 hour: ${in1h}`,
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

  const hintLines = getAllMcpServers(project)
    .filter((s) => s.enabled !== false && s.contextHint && String(s.contextHint).trim())
    .map((s) => `[${s.name}]: ${String(s.contextHint).trim()}`);
  if (hintLines.length) {
    parts.push(
      "MANDATORY per-server context rules — these have the SAME priority as the MANDATORY tool usage rules above.\n"
      + "If the user's request matches any condition described below, you MUST call the specified server's tool.\n"
      + hintLines.join("\n")
    );
  }

  parts.push(
    "CRITICAL argument rules for create_scheduled_job:\n"
    + "  scheduleJson MUST be one of these exact shapes (pick by user intent):\n"
    + `    once:     {\"type\":\"once\",\"runAt\":\"<ISO-8601 UTC, e.g. ${new Date(Date.now()+5*60000).toISOString()}>\"}\n`
    + "    interval: {\"type\":\"interval\",\"intervalMs\":<milliseconds, e.g. 300000 for 5min>}\n"
    + "    cron:     {\"type\":\"cron\",\"cron\":\"<cron expression>\"}\n"
    + "  targetJson MUST be: {\"type\":\"run\",\"prompt\":\"<what to do>\"}\n"
    + "  targetJson.type = \"run\" always. NEVER use \"command\", \"script\", \"shell\", \"tool\".\n"
    + "  projectId MUST be the real UUID from context, never \"default\"."
  );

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

async function maybeExecuteMcpTool(run, messages, project, provider, apiKey, baseUrl, generation) {
  const allServers = getAllMcpServers(project);
  if (!allServers.length) {
    return null;
  }

  const toolCatalog = await listToolsForProject(project);
  const availableTools = toolCatalog.filter((tool) =>
    tool.toolName !== "__connection_error__"
    && (tool.allowWriteTools || tool.annotations?.readOnlyHint !== false)
  );
  if (!availableTools.length) {
    return {
      toolCatalog,
      extraContextBlocks: [
        "MCP runtime note:\nConfigured MCP servers are present, but no tools were available during this run.",
      ],
      auditText: "",
    };
  }

  console.log("[MCP planner] run.projectId=%s run.chatId=%s run.branchId=%s", run.projectId, run.chatId, run.branchId);
  reportActivity(run.id, "⚙ Выбираю инструмент MCP...");
  const plannerReply = await requestOpenAIResponse({
    model: run.model || project.defaultModel || "gpt-4.1-mini",
    provider,
    apiKey,
    baseUrl,
    generation,
    instructions: buildMcpToolPlannerInstructions(run, project, toolCatalog, messages),
    input: buildInputMessages(messages),
    maxOutputTokens: 500,
    _logCtx: { projectId: run.projectId, runId: run.id, branchId: run.branchId, chatId: run.chatId, step: "mcp_planner" },
  });

  const toolCall = parseMcpToolCallBlock(plannerReply);
  if (!toolCall) {
    return {
      toolCatalog,
      extraContextBlocks: [
        `MCP tools were available for this run (${availableTools.length}), but no MCP tool call was selected.`,
      ],
      auditText: "",
    };
  }

  // Override context fields the model may have hallucinated with real runtime values.
  if (toolCall.arguments && typeof toolCall.arguments === "object") {
    if ("projectId" in toolCall.arguments) toolCall.arguments.projectId = run.projectId;
    if (toolCall.arguments.targetJson && typeof toolCall.arguments.targetJson === "object") {
      if (!toolCall.arguments.targetJson.chatId) toolCall.arguments.targetJson.chatId = run.chatId || undefined;
      if (!toolCall.arguments.targetJson.branchId) toolCall.arguments.targetJson.branchId = run.branchId || undefined;
    }
  }

  try {
    reportActivity(run.id, `⚙ ${toolCall.tool}...`);
    const toolOutcome = await callToolForProject(project, toolCall.server, toolCall.tool, toolCall.arguments, {
      runId: run.id,
      branchId: run.branchId,
      chatId: run.chatId,
    });
    return {
      toolCatalog,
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
      toolCatalog,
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

function hasExplicitMcpIntent(messages) {
  const latestUserText = [...(Array.isArray(messages) ? messages : [])]
    .reverse()
    .find((message) => message?.role === "user")?.contentText || "";
  const text = String(latestUserText).trim().toLowerCase();
  if (!text) return false;
  return (
    /https?:\/\//i.test(text)
    || /\b(mcp|docker|portainer|rag|url|website|web)\b/i.test(text)
    || /\b(файл|файлы|папк|директор|проект|код|интернет|сайт|контейнер|образ|стек|сервер)\w*/i.test(text)
    || /\b(найди|найти|поищи|поиск|прочитай|прочесть|открой|покажи|список|создай|запиши|сохрани|измени|удали|запусти|проверь)\w*/i.test(text)
  );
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
    .replace(/\n?\[TASK_STATE\][\s\S]*?\[\/TASK_STATE\]\n?/gim, "\n")
    .replace(/\n?\[TASK_STEP_UPDATE\][\s\S]*?\[\/TASK_STEP_UPDATE\]\n?/gim, "\n")
    .replace(/\n?\[TASK_STATE\][\s\S]*$/im, "\n")
    .replace(/\n?\[TASK_STEP_UPDATE\][\s\S]*$/im, "\n")
    .trim();
}

function parseTaskStateBlock(text) {
  const match = String(text || "").match(/\[TASK_STATE\]([\s\S]*?)\[\/TASK_STATE\]/im);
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
  const match = String(text || "").match(new RegExp(`\\[${tagName}\\]([\\s\\S]*?)\\[\\/${tagName}\\]`, "im"));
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

function buildLaneDispatchAuditBlock(laneDispatch) {
  const normalized = laneDispatch && typeof laneDispatch === "object"
    ? laneDispatch
    : {};
  const compound = normalized.compoundTask && typeof normalized.compoundTask === "object"
    ? normalized.compoundTask
    : {};
  const decompositionPlan = normalized.decompositionPlan && typeof normalized.decompositionPlan === "object"
    ? normalized.decompositionPlan
    : {};
  const decompositionTasks = Array.isArray(decompositionPlan.tasks)
    ? decompositionPlan.tasks
    : [];

  return [
    "[LANE_DISPATCH]",
    `lane: ${cleanSingleLine(normalized.lane || "none", 80) || "none"}`,
    `route_key: ${cleanSingleLine(normalized.routeKey || "none", 120) || "none"}`,
    `execution_backend: ${cleanSingleLine(normalized.executionBackend || "none", 40) || "none"}`,
    `backend_mode: ${cleanSingleLine(normalized.backendMode || "none", 40) || "none"}`,
    `execution_strategy: ${cleanSingleLine(normalized.executionStrategy || "single_lane", 40) || "single_lane"}`,
    `compound_task: ${compound.isCompound === true ? "yes" : "no"}`,
    `compound_operations: ${Array.isArray(compound.operations) && compound.operations.length ? compound.operations.join(", ") : "none"}`,
    `decomposition_task_count: ${decompositionTasks.length}`,
    `decomposition_reason: ${cleanSingleLine(decompositionPlan.reason || "none", 280) || "none"}`,
    `reason: ${cleanSingleLine(normalized.reason || "none", 300) || "none"}`,
    ...(decompositionTasks.length
      ? decompositionTasks.map((task) => {
          const dependsOn = Array.isArray(task.dependsOn) && task.dependsOn.length
            ? task.dependsOn.join(",")
            : "none";
          return `decomposition_task: ${cleanSingleLine(task.id || "step", 40)} | ${cleanSingleLine(task.type || "general_task", 80)} | lane=${cleanSingleLine(task.lane || "general", 80)} | depends_on=${dependsOn} | goal=${cleanSingleLine(task.goal || "", 180)}`;
        })
      : []),
    "[/LANE_DISPATCH]",
  ].join("\n");
}

function buildAgentsSdkAuditBlock(laneDispatch, sdkResult) {
  const rawSdkResult = sdkResult?.rawSdkResult && typeof sdkResult.rawSdkResult === "object"
    ? sdkResult.rawSdkResult
    : {};

  return [
    buildLaneDispatchAuditBlock(laneDispatch),
    [
      "[AGENTS_SDK_EXECUTION]",
      `lane: ${cleanSingleLine(laneDispatch?.lane || "general", 80) || "general"}`,
      `status: ${sdkResult?.ok === true ? "completed" : "failed"}`,
      `used_sources: ${(sdkResult?.usedSources || []).join(", ") || "none"}`,
      `used_tools: ${(sdkResult?.usedTools || []).join(", ") || "none"}`,
      `connected_server_count: ${Number(rawSdkResult.connectedServerCount || 0)}`,
      `failed_server_count: ${Number(rawSdkResult.failedServerCount || 0)}`,
      `item_count: ${Number(rawSdkResult.itemCount || 0)}`,
      `response_id: ${cleanSingleLine(rawSdkResult.responseId || "none", 120) || "none"}`,
      "[/AGENTS_SDK_EXECUTION]",
    ].join("\n"),
  ].filter(Boolean).join("\n\n");
}

function resolveWorkflowLaneDispatch(params = {}) {
  const run = params.run || {};
  const workflowState = params.workflowState && typeof params.workflowState === "object"
    ? params.workflowState
    : {};

  return resolveLaneDispatch({
    ...params,
    run,
    messages: params.messages || params.rawMessages || [],
    task: run.task,
    workflow: { state: workflowState },
    routerDecision: workflowState.routerDecision,
    routingDecision: workflowState.routingDecision || workflowState.routerDecision,
  });
}

function normalizeSdkMessages(rawMessages = [], fallbackMessages = []) {
  if (Array.isArray(rawMessages) && rawMessages.length > 0) {
    return rawMessages.map((message) => ({
      role: message.role,
      contentText: String(message.contentText || message.content || "").trim(),
    }));
  }

  return (Array.isArray(fallbackMessages) ? fallbackMessages : []).map((message) => ({
    role: message.role,
    contentText: Array.isArray(message.content)
      ? message.content.map((part) => part?.text || "").join(" ").trim()
      : String(message.content || "").trim(),
  }));
}

function buildSdkExecutionResult(laneDispatch, sdkResult) {
  const finalText = String(sdkResult?.finalText || sdkResult?.blockedReason || "").trim();
  const toolCallLog = Array.isArray(sdkResult?.usedTools)
    ? sdkResult.usedTools.map((toolName, index) => ({
        iteration: index + 1,
        server: toolName.includes("-") ? toolName.split("-")[0] : "sdk",
        tool: toolName,
        args: {},
        ok: true,
        result: "completed",
      }))
    : [];

  return {
    finalText,
    resultSummary: summarizeReply(finalText, 600),
    succeeded: sdkResult?.ok === true,
    exitReason: sdkResult?.ok === true ? null : "sdk_failed",
    failureSummary: sdkResult?.ok === true ? null : (finalText || "Agents SDK execution failed."),
    iterations: 1,
    toolCallLog,
    executionBackend: laneDispatch.executionBackend,
    laneDispatch,
    rawSdkResult: sdkResult?.rawSdkResult || {},
  };
}

function summarizeDecompositionStepResult(step, result) {
  return {
    stepId: String(step?.id || "").trim() || "step",
    type: String(step?.type || "").trim() || "general_task",
    lane: String(step?.lane || "").trim() || "general",
    ok: result?.ok === true,
    finalText: String(result?.finalText || result?.blockedReason || "").trim(),
    artifactPaths: Array.isArray(result?.artifactPaths) ? result.artifactPaths : [],
    usedTools: Array.isArray(result?.usedTools) ? result.usedTools : [],
    usedSources: Array.isArray(result?.usedSources) ? result.usedSources : [],
  };
}

function extractDecompositionExecutionFromSdkResult(sdkResult) {
  const execution = sdkResult?.rawSdkResult?.decompositionExecution;
  if (execution && typeof execution === "object" && !Array.isArray(execution)) {
    return execution;
  }
  return null;
}

const ALLOWED_DECOMPOSITION_STEP_TYPES = new Set([
  "external_fetch",
  "project_search",
  "file_write",
  "file_update",
  "diagnostics_check",
  "general_task",
]);

const STEP_TYPE_TO_LANE = {
  external_fetch: "external_research",
  project_search: "project_knowledge",
  file_write: "file_action",
  file_update: "file_action",
  diagnostics_check: "diagnostics",
  general_task: "general",
};

function validateAndNormalizeDecompositionPlan(plan, fallbackPlan) {
  const fallback = fallbackPlan && typeof fallbackPlan === "object" ? fallbackPlan : { strategy: "single_lane", reason: "fallback", tasks: [] };
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
    return { ok: false, reason: "Planner returned non-object payload.", plan: fallback };
  }

  const rawTasks = Array.isArray(plan.tasks) ? plan.tasks : [];
  if (!rawTasks.length) {
    return { ok: false, reason: "Planner returned empty tasks array.", plan: fallback };
  }

  const normalizedTasks = [];
  const seenIds = new Set();
  for (let index = 0; index < rawTasks.length; index += 1) {
    const item = rawTasks[index];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, reason: `Task at index ${index} is invalid.`, plan: fallback };
    }

    const type = cleanSingleLine(item.type || "", 80);
    if (!ALLOWED_DECOMPOSITION_STEP_TYPES.has(type)) {
      return { ok: false, reason: `Unsupported step type "${type || "unknown"}".`, plan: fallback };
    }

    const lane = cleanSingleLine(item.lane || STEP_TYPE_TO_LANE[type] || "", 80);
    if (lane !== STEP_TYPE_TO_LANE[type]) {
      return { ok: false, reason: `Step type "${type}" must use lane "${STEP_TYPE_TO_LANE[type]}".`, plan: fallback };
    }

    const stepId = cleanSingleLine(item.id || `step${index + 1}`, 40) || `step${index + 1}`;
    if (seenIds.has(stepId)) {
      return { ok: false, reason: `Duplicate step id "${stepId}".`, plan: fallback };
    }
    seenIds.add(stepId);

    const dependsOn = Array.isArray(item.dependsOn)
      ? item.dependsOn.map((value) => cleanSingleLine(value, 40)).filter(Boolean)
      : [];

    for (const dep of dependsOn) {
      if (!seenIds.has(dep)) {
        return { ok: false, reason: `Step "${stepId}" depends on unknown or future step "${dep}".`, plan: fallback };
      }
    }

    normalizedTasks.push({
      id: stepId,
      type,
      lane,
      goal: cleanSingleLine(item.goal || "", 240) || fallback.tasks[index]?.goal || `Execute ${type}.`,
      input: item.input && typeof item.input === "object" && !Array.isArray(item.input)
        ? item.input
        : {},
      dependsOn,
    });
  }

  return {
    ok: true,
    reason: "",
    plan: {
      strategy: "decompose",
      reason: cleanSingleLine(plan.reason || fallback.reason || "Model-generated decomposition plan.", 240),
      plannerSource: "model",
      tasks: normalizedTasks,
    },
  };
}

async function generateModelDecompositionPlan(run, project, laneDispatch, messages) {
  const fallbackPlan = laneDispatch?.decompositionPlan && typeof laneDispatch.decompositionPlan === "object"
    ? laneDispatch.decompositionPlan
    : { strategy: "decompose", reason: "Heuristic fallback plan.", tasks: [] };
  const { provider, apiKey, baseUrl, generation } = extractApiSettings(project);
  if (!isOpenAICompatibleProvider(provider) || !apiKey) {
    return {
      ok: false,
      plan: {
        ...fallbackPlan,
        plannerSource: "heuristic",
      },
      plannerSource: "heuristic",
      reason: "OpenAI-compatible planner is unavailable for this project.",
    };
  }

  const lastUserMessage = [...(Array.isArray(messages) ? messages : [])]
    .reverse()
    .find((message) => message?.role === "user");
  const userText = String(lastUserMessage?.contentText || lastUserMessage?.content || "").trim();

  const instructions = [
    "You are a strict task decomposition planner.",
    "Return only valid JSON.",
    "Decompose the user's request into a short ordered execution plan.",
    "Use only the allowed step types and their required lanes:",
    "- external_fetch -> external_research",
    "- project_search -> project_knowledge",
    "- file_write -> file_action",
    "- file_update -> file_action",
    "- diagnostics_check -> diagnostics",
    "- general_task -> general",
    "Rules:",
    "- Keep the plan short, maximum 4 steps.",
    "- dependsOn may reference only previous step ids.",
    "- If the request is compound, strategy must be decompose.",
    "- Do not invent unsupported step types.",
    "- Preserve obvious file paths and URLs in input when present.",
    "Return exactly this JSON shape:",
    '{"strategy":"decompose","reason":"...","tasks":[{"id":"step1","type":"external_fetch","lane":"external_research","goal":"...","input":{"url":"https://..."},"dependsOn":[]}]}',
  ].join("\n");

  try {
    const raw = await requestOpenAIResponse({
      model: run.model || project.defaultModel || "gpt-4.1-mini",
      provider,
      apiKey,
      baseUrl,
      generation,
      instructions,
      input: [{
        role: "user",
        content: [
          {
            type: "input_text",
            text: [
              `User request:\n${userText || "unknown"}`,
              "",
              `Heuristic fallback plan:\n${JSON.stringify(fallbackPlan, null, 2)}`,
            ].join("\n"),
          },
        ],
      }],
      maxOutputTokens: 1200,
      _logCtx: { projectId: run.projectId, runId: run.id, branchId: run.branchId, chatId: run.chatId, step: "decomposition_planner" },
    });

    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      const match = String(raw || "").match(/\{[\s\S]*\}/);
      if (match) {
        parsed = JSON.parse(match[0]);
      }
    }

    const validated = validateAndNormalizeDecompositionPlan(parsed, fallbackPlan);
    if (!validated.ok) {
      return {
        ok: false,
        plan: {
          ...fallbackPlan,
          plannerSource: "heuristic",
        },
        plannerSource: "heuristic",
        reason: validated.reason,
      };
    }

    return {
      ok: true,
      plan: validated.plan,
      plannerSource: "model",
      reason: "",
    };
  } catch (error) {
    return {
      ok: false,
      plan: {
        ...fallbackPlan,
        plannerSource: "heuristic",
      },
      plannerSource: "heuristic",
      reason: cleanSingleLine(error?.message || "Planner request failed.", 240),
    };
  }
}

function mergeDecompositionExecutionState(baseState, sdkResult) {
  const normalizedBase = baseState && typeof baseState === "object" && !Array.isArray(baseState)
    ? baseState
    : {};
  const execution = extractDecompositionExecutionFromSdkResult(sdkResult);
  if (!execution) {
    return normalizedBase;
  }

  return {
    ...normalizedBase,
    decompositionExecution: execution,
  };
}

function buildDecompositionStepMessages(params = {}) {
  const originalMessages = Array.isArray(params.originalMessages) ? params.originalMessages : [];
  const step = params.step && typeof params.step === "object" ? params.step : {};
  const allResults = Array.isArray(params.previousResults) ? params.previousResults : [];
  const resultMap = new Map(allResults.map((item) => [item.stepId, item]));
  const dependencyIds = Array.isArray(step.dependsOn) ? step.dependsOn : [];
  const dependencyResults = dependencyIds
    .map((stepId) => resultMap.get(stepId))
    .filter(Boolean);

  const lastUserMessage = [...originalMessages]
    .reverse()
    .find((message) => message?.role === "user");
  const originalRequest = String(lastUserMessage?.contentText || lastUserMessage?.content || "").trim();

  const stepContextLines = [
    originalRequest ? `Исходный запрос пользователя:\n${originalRequest}` : "",
    `Текущий шаг плана: ${String(step.id || "").trim() || "step"}`,
    `Тип шага: ${String(step.type || "").trim() || "general_task"}`,
    `Lane шага: ${String(step.lane || "").trim() || "general"}`,
    step.goal ? `Цель шага:\n${String(step.goal).trim()}` : "",
    step.input && typeof step.input === "object" && Object.keys(step.input).length
      ? `Вход шага JSON:\n${JSON.stringify(step.input, null, 2)}`
      : "",
    dependencyResults.length
      ? [
          "Результаты зависимостей:",
          ...dependencyResults.map((item) => [
            `- ${item.stepId} (${item.lane}, ok=${item.ok ? "true" : "false"})`,
            item.finalText ? `  Текст результата: ${item.finalText}` : "",
            item.artifactPaths?.length ? `  Артефакты: ${item.artifactPaths.join(", ")}` : "",
          ].filter(Boolean).join("\n")),
        ].join("\n")
      : "",
  ].filter(Boolean);

  return [{
    role: "user",
    contentText: stepContextLines.join("\n\n"),
  }];
}

function buildDecompositionAuditBlock(laneDispatch, execution) {
  const results = Array.isArray(execution?.stepResults) ? execution.stepResults : [];

  return [
    buildLaneDispatchAuditBlock(laneDispatch),
    "[DECOMPOSITION_EXECUTION]",
    `status: ${execution?.ok === true ? "completed" : "failed"}`,
    `planner_source: ${cleanSingleLine(execution?.plannerSource || execution?.rawSdkResult?.plannerSource || "unknown", 40) || "unknown"}`,
    `step_count: ${results.length}`,
    `resumed_from_state: ${execution?.resumedFromState === true ? "yes" : "no"}`,
    `failure_step_id: ${cleanSingleLine(execution?.failedStepId || "none", 80) || "none"}`,
    ...results.map((item) => `step: ${cleanSingleLine(item.stepId, 40)} | lane=${cleanSingleLine(item.lane, 80)} | ok=${item.ok ? "true" : "false"} | tools=${(item.usedTools || []).join(", ") || "none"}`),
    "[/DECOMPOSITION_EXECUTION]",
  ].join("\n");
}

async function executeDecompositionPlan(run, project, laneDispatch, messages) {
  const existingExecution = laneDispatch?.decompositionExecution && typeof laneDispatch.decompositionExecution === "object"
    ? laneDispatch.decompositionExecution
    : {};
  const plannerOutcome = existingExecution?.plan
    ? {
        ok: true,
        plan: existingExecution.plan,
        plannerSource: cleanSingleLine(existingExecution.plan?.plannerSource || "state", 40) || "state",
        reason: "",
      }
    : await generateModelDecompositionPlan(run, project, laneDispatch, messages);
  const decompositionPlan = plannerOutcome?.plan && typeof plannerOutcome.plan === "object"
    ? plannerOutcome.plan
    : {};
  const tasks = Array.isArray(decompositionPlan.tasks) ? decompositionPlan.tasks : [];
  const existingStepResults = Array.isArray(existingExecution.stepResults)
    ? existingExecution.stepResults.filter((item) => item && item.ok === true && item.stepId)
    : [];
  const existingResultMap = new Map(existingStepResults.map((item) => [String(item.stepId), item]));

  if (!tasks.length) {
    return {
      ok: false,
      failedStepId: "",
      stepResults: [],
      finalText: "",
      blockedReason: "Decomposition plan has no executable tasks.",
      usedSources: [],
      usedTools: [],
      artifactPaths: [],
      resumedFromState: existingStepResults.length > 0,
      plannerSource: plannerOutcome?.plannerSource || "heuristic",
      rawSdkResult: {
        phase: 3,
        runtime: "decomposition-executor",
        plannerSource: plannerOutcome?.plannerSource || "heuristic",
        plannerReason: plannerOutcome?.reason || "",
        decompositionExecution: {
          plan: decompositionPlan,
          stepResults: [],
          failedStepId: "",
          completedStepIds: [],
        },
      },
    };
  }

  const stepResults = [];
  const usedSources = new Set();
  const usedTools = new Set();
  const artifactPaths = new Set();

  for (const existing of existingStepResults) {
    stepResults.push(existing);
    (existing.usedSources || []).forEach((item) => usedSources.add(item));
    (existing.usedTools || []).forEach((item) => usedTools.add(item));
    (existing.artifactPaths || []).forEach((item) => artifactPaths.add(item));
  }

  for (const step of tasks) {
    const stepId = String(step?.id || "").trim() || `step${stepResults.length + 1}`;
    const stepLane = String(step?.lane || "").trim() || "general";
    if (existingResultMap.has(stepId)) {
      reportActivity(run.id, `⚙ Пропускаю уже выполненный шаг ${stepId} (${stepLane})...`);
      continue;
    }

    reportActivity(run.id, `⚙ Выполняю шаг ${stepId} (${stepLane})...`);

    const stepMessages = buildDecompositionStepMessages({
      originalMessages: messages,
      step,
      previousResults: stepResults,
    });

    const stepSdkResult = await runProjectAgent({
      run,
      project,
      lane: stepLane,
      messages: stepMessages,
    });

    const summarized = summarizeDecompositionStepResult(step, stepSdkResult);
    stepResults.push(summarized);
    summarized.usedSources.forEach((item) => usedSources.add(item));
    summarized.usedTools.forEach((item) => usedTools.add(item));
    summarized.artifactPaths.forEach((item) => artifactPaths.add(item));

    if (!stepSdkResult.ok) {
      const failedExecution = {
        plan: decompositionPlan,
        stepResults,
        failedStepId: stepId,
        completedStepIds: stepResults.filter((item) => item.ok).map((item) => item.stepId),
      };
      return {
        ok: false,
        failedStepId: stepId,
        stepResults,
        finalText: "",
        blockedReason: stepSdkResult.blockedReason || `Step ${stepId} failed.`,
        usedSources: Array.from(usedSources),
        usedTools: Array.from(usedTools),
        artifactPaths: Array.from(artifactPaths),
        resumedFromState: existingStepResults.length > 0,
        plannerSource: plannerOutcome?.plannerSource || "heuristic",
        rawSdkResult: {
          phase: 3,
          runtime: "decomposition-executor",
          failedStep: summarized,
          plan: decompositionPlan,
          plannerSource: plannerOutcome?.plannerSource || "heuristic",
          plannerReason: plannerOutcome?.reason || "",
          decompositionExecution: failedExecution,
        },
      };
    }
  }

  const finalText = stepResults.length
    ? String(stepResults[stepResults.length - 1].finalText || "").trim()
    : "";
  const completedExecution = {
    plan: decompositionPlan,
    stepResults,
    failedStepId: "",
    completedStepIds: stepResults.filter((item) => item.ok).map((item) => item.stepId),
  };

  return {
    ok: true,
    failedStepId: "",
    stepResults,
    finalText,
    blockedReason: "",
    usedSources: Array.from(usedSources),
    usedTools: Array.from(usedTools),
    artifactPaths: Array.from(artifactPaths),
    resumedFromState: existingStepResults.length > 0,
    plannerSource: plannerOutcome?.plannerSource || "heuristic",
    rawSdkResult: {
      phase: 3,
      runtime: "decomposition-executor",
      plan: decompositionPlan,
      plannerSource: plannerOutcome?.plannerSource || "heuristic",
      plannerReason: plannerOutcome?.reason || "",
      decompositionExecution: completedExecution,
    },
  };
}

function buildDirectToolSuccessReply(run, mcpExecution) {
  const toolOutcome = mcpExecution?.toolOutcome;
  const toolCall = mcpExecution?.toolCall;
  if (!toolOutcome || !toolCall) {
    return null;
  }

  const serverName = String(toolOutcome.serverName || toolCall.server || "").trim();
  const toolName = String(toolOutcome.toolName || toolCall.tool || "").trim();
  const args = toolOutcome.args && typeof toolOutcome.args === "object"
    ? toolOutcome.args
    : {};

  if (serverName !== "filesystem") {
    return null;
  }

  const pathValue = String(args.path || "").trim();
  if (!pathValue) {
    return null;
  }

  let userText = "";
  if (toolName === "write_file") {
    userText = `Файл \`${pathValue}\` создан и заполнен указанным содержимым.`;
  } else if (toolName === "delete_file") {
    userText = `Файл \`${pathValue}\` удалён.`;
  } else if (toolName === "create_directory") {
    userText = `Папка \`${pathValue}\` создана.`;
  } else {
    return null;
  }

  if (!run?.taskId) {
    return userText;
  }

  return [
    userText,
    "",
    buildTaskStateAuditBlock({
      stage: "done",
      currentStep: "Requested filesystem change completed successfully.",
      expectedAction: "none",
    }),
    "",
    buildTaskStepAuditBlock({}),
  ].join("\n");
}

function buildWorkflowRouteContextBlock(preludeRouteOutcome) {
  const context = preludeRouteOutcome?.context;
  if (!context || typeof context !== "object") {
    return null;
  }

  const routeKey = String(
    context.routerDecision
    || context.routingDecision?.edgeKey
    || context.routingDecision
    || ""
  ).trim();
  if (!routeKey) {
    return null;
  }

  const reasoning = String(
    context.routingDecision?.reasoning
    || context.routerReasoning
    || ""
  ).trim();
  const decompositionPlan = context.decompositionPlan && typeof context.decompositionPlan === "object"
    ? context.decompositionPlan
    : {};
  const decompositionTasks = Array.isArray(decompositionPlan.tasks)
    ? decompositionPlan.tasks
    : [];

  const routeHints = {
    route_project_knowledge: "Use project knowledge first. Prefer RAG or indexed project context before web search.",
    route_external_research: "Use external information flow. Prefer web search or other current public sources.",
    route_file_action: "The task is file-oriented. Prefer filesystem/tool execution over descriptive answers.",
    route_deployment: "The task belongs to the deployment lane. Stay tool-driven and infrastructure-aware.",
    route_diagnostics: "The task belongs to the diagnostics lane. Prefer inspection, logs, verification, and minimal repair steps.",
    route_general: "Use the general execution lane.",
    route_clarification: "Critical details are missing. Ask a short clarification question instead of guessing.",
  };

  return [
    "## Workflow Routing Decision",
    `Selected route: ${routeKey}`,
    routeHints[routeKey] || "",
    reasoning ? `Router reasoning: ${reasoning}` : "",
    decompositionPlan.strategy === "decompose" ? `Execution strategy: ${decompositionPlan.strategy}` : "",
    decompositionPlan.reason ? `Decomposition reason: ${String(decompositionPlan.reason).trim()}` : "",
    ...(decompositionTasks.length
      ? [
          "Decomposition tasks:",
          ...decompositionTasks.map((task) => {
            const dependsOn = Array.isArray(task.dependsOn) && task.dependsOn.length
              ? task.dependsOn.join(", ")
              : "none";
            return `- ${task.id}: ${task.type} -> lane=${task.lane}; dependsOn=${dependsOn}; goal=${task.goal}`;
          }),
        ]
      : []),
  ].filter(Boolean).join("\n");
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
      content: item.role === "assistant"
        ? stripTaskStateBlock(item.contentText)
        : String(item.contentText || "").trim()
    }))
    .filter((item) => item.content);
}

async function requestOpenAIResponse({ model, provider = "openai", apiKey, baseUrl, instructions, input, maxOutputTokens, generation = {}, metrics, _logCtx }) {
  const t0 = Date.now();
  const requestedMaxOutputTokens = Number(maxOutputTokens) || 0;
  if (provider === "ollama") {
    const result = await requestOllamaChat({
      baseUrl,
      model,
      instructions,
      input,
      maxOutputTokens: requestedMaxOutputTokens,
      generation,
    });
    if (_logCtx) {
      logPrompt(_logCtx, {
        model,
        instructions,
        input,
        response: result.text,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        durationMs: Date.now() - t0,
      });
    }
    if (metrics && typeof metrics === "object") {
      Object.assign(metrics, {
        provider,
        model,
        durationMs: result.usage.totalDurationMs || Date.now() - t0,
        promptDurationMs: result.usage.promptDurationMs,
        generationDurationMs: result.usage.generationDurationMs,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        totalTokens: Number(result.usage.inputTokens || 0) + Number(result.usage.outputTokens || 0),
      });
    }
    return result.text;
  }
  const effectiveMaxOutputTokens = provider === "lmstudio"
    ? Math.max(requestedMaxOutputTokens || 512, 512)
    : requestedMaxOutputTokens || undefined;
  const response = await fetch(`${String(baseUrl || openaiBaseUrl).replace(/\/$/, "")}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      instructions,
      input,
      max_output_tokens: effectiveMaxOutputTokens,
      ...(Number.isFinite(Number(generation.temperature)) ? { temperature: Number(generation.temperature) } : {}),
      ...(Number.isFinite(Number(generation.topP)) ? { top_p: Number(generation.topP) } : {}),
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

  if (_logCtx) {
    logPrompt(_logCtx, {
      model,
      instructions,
      input,
      response: outputText.trim(),
      inputTokens: payload.usage?.input_tokens,
      outputTokens: payload.usage?.output_tokens,
      durationMs: Date.now() - t0,
    });
  }

  if (metrics && typeof metrics === "object") {
    const inputTokens = payload.usage?.input_tokens;
    const outputTokens = payload.usage?.output_tokens;
    Object.assign(metrics, {
      provider,
      model,
      durationMs: Date.now() - t0,
      inputTokens,
      outputTokens,
      totalTokens: Number(inputTokens || 0) + Number(outputTokens || 0),
    });
  }

  return outputText.trim();
}

async function generateAssistantReply(run, messages, project, options = {}) {
  const resolvedProject = project || await apiGet(`/projects/${run.projectId}`);
  const { provider, apiKey, baseUrl, generation } = extractApiSettings(resolvedProject);
  const executionPlan = resolveExecutionPlan(run, resolvedProject);
  const preludeRouteOutcome = options.preludeRouteOutcome || null;
  const routedLaneSource = String(
    preludeRouteOutcome?.context?.routerDecision
    || preludeRouteOutcome?.context?.routingDecision?.edgeKey
    || preludeRouteOutcome?.context?.routingDecision
    || ""
  ).trim();
  const laneDispatch = resolveWorkflowLaneDispatch({
    lane: routedLaneSource,
    run,
    messages,
    workflowState: preludeRouteOutcome?.context || {},
  });

  if (!isOpenAICompatibleProvider(provider)) {
    throw new Error(`Unsupported API provider: ${provider}. Use openai, lmstudio or ollama.`);
  }

  if (!apiKey) {
    throw new Error("Project API key is not configured.");
  }

  const input = buildInputMessages(messages);
  if (!input.length) {
    throw new Error("No user or assistant messages available for model input.");
  }

  if (laneDispatch.executionBackend === "sdk" && provider !== "ollama") {
    reportActivity(run.id, `⚙ Выполняю через Agents SDK (${laneDispatch.lane || "general"})...`);
    const sdkResult = laneDispatch.executionStrategy === "decompose"
      ? await executeDecompositionPlan(run, resolvedProject, laneDispatch, messages)
      : await runProjectAgent({
          run,
          project: resolvedProject,
          lane: laneDispatch.lane || "general",
          messages,
        });

    if (!sdkResult.ok) {
      throw new Error(sdkResult.blockedReason || "Agents SDK execution failed.");
    }

    return {
      rawReply: String(sdkResult.finalText || "").trim(),
      mcpAuditText: laneDispatch.executionStrategy === "decompose"
        ? buildDecompositionAuditBlock(laneDispatch, sdkResult)
        : buildAgentsSdkAuditBlock(laneDispatch, sdkResult),
      executionPlan,
    };
  }

  reportActivity(run.id, "⚙ Думаю...");
  const workflowNodes = executionPlan?.workflowGraph?.nodes || [];
  const isDirectAnswerWorkflow = executionPlan?.engine === "workflow"
    && !workflowNodes.some((node) => ["agent_loop", "llm_router", "mcp_tool"].includes(node.type))
    && !workflowNodes.some((node) => String(node.stage || "").trim() === "planning");
  const mcpExecution = isDirectAnswerWorkflow && !hasExplicitMcpIntent(messages)
    ? null
    : await maybeExecuteMcpTool(
        run,
        messages,
        resolvedProject,
        provider,
        apiKey,
        baseUrl,
        generation,
      );
  const directToolReply = buildDirectToolSuccessReply(run, mcpExecution);
  if (directToolReply) {
    return {
      rawReply: directToolReply,
      mcpAuditText: [
        buildLaneDispatchAuditBlock(laneDispatch),
        mcpExecution?.auditText || "",
      ].filter(Boolean).join("\n\n"),
      executionPlan,
    };
  }

  // If agent_loop ran in prelude, inject its result as context for the model
  const agentLoopText = preludeRouteOutcome?.context?.agentLoopResult
    ? String(preludeRouteOutcome.context.agentLoopResult).trim()
    : null;
  const agentLoopFailed = preludeRouteOutcome?.context?.agentLoopFailed === true;
  const workflowRouteContext = buildWorkflowRouteContextBlock(preludeRouteOutcome);

  const extraContextBlocks = [
    ...buildWorkflowContextBlocks(executionPlan),
    ...(workflowRouteContext ? [workflowRouteContext] : []),
    ...(mcpExecution?.extraContextBlocks || []),
    ...(agentLoopText && agentLoopFailed
      ? [
          "## Agent Loop — Задача не выполнена\n"
          + agentLoopText
          + "\n\nСообщи пользователю об ошибке на русском языке. "
          + "Объясни что именно не получилось, какой инструмент или шаг завершился с ошибкой, "
          + "и что нужно сделать чтобы повторить задачу (например: уточнить параметры, проверить доступ). "
          + "Не пытайся самостоятельно повторить задачу.",
        ]
      : agentLoopText
        ? [`Agent loop result (use this as the basis for your reply, do not repeat research):\n${agentLoopText}`]
        : []),
  ];

  const instructions = buildInstructions(run, resolvedProject, {
    extraContextBlocks,
    executionPlan,
    toolCatalog: mcpExecution?.toolCatalog || [],
  });

  reportActivity(run.id, "⚙ Формирую ответ...");
  const modelMetrics = {};
  const rawReply = await requestOpenAIResponse({
    model: run.model || resolvedProject.defaultModel || "gpt-4.1-mini",
    provider,
    apiKey,
    baseUrl,
    generation,
    instructions,
    input,
    maxOutputTokens: run.maxTokens || resolvedProject.defaultMaxTokens || undefined,
    metrics: modelMetrics,
    _logCtx: { projectId: run.projectId, runId: run.id, branchId: run.branchId, chatId: run.chatId, step: "main_agent" },
  });

  return {
    rawReply,
    mcpAuditText: [
      buildLaneDispatchAuditBlock(laneDispatch),
      mcpExecution?.auditText || "",
    ].filter(Boolean).join("\n\n"),
    executionPlan,
    modelMetrics,
  };
}

async function executeWorkflowSubagent(project, params = {}) {
  const { provider, apiKey, baseUrl, generation } = extractApiSettings(project);
  if (!isOpenAICompatibleProvider(provider)) {
    throw new Error(`Unsupported API provider for subagent: ${provider}. Use openai, lmstudio or ollama.`);
  }
  if (!apiKey) {
    throw new Error("Project API key is not configured.");
  }

  const prompt = String(params.prompt || "").trim();
  if (!prompt) {
    throw new Error("Subagent prompt is required.");
  }

  const contextJson = params.context && typeof params.context === "object" && !Array.isArray(params.context)
    ? params.context
    : {};
  const taskJson = params.task && typeof params.task === "object" && !Array.isArray(params.task)
    ? params.task
    : {};
  const taskBlock = Object.keys(taskJson).length
    ? JSON.stringify(taskJson, null, 2)
    : "{}";
  const contextBlock = Object.keys(contextJson).length
    ? JSON.stringify(contextJson, null, 2)
    : "{}";

  const instructions = [
    "You are a narrow scoped subagent running inside a parent task workflow.",
    "Do only the requested micro-task.",
    "Do not expand scope.",
    "Return a concise useful result that can be consumed by the parent workflow.",
    "If the request is unclear, state exactly what is missing.",
    "No tool calls. No recursive delegation.",
  ].join("\n");

  const input = [{
    role: "user",
    content: [
      { type: "input_text", text: [
        `Subagent task: ${prompt}`,
        "",
        "Task context JSON:",
        taskBlock,
        "",
        "Workflow state/context JSON:",
        contextBlock,
      ].join("\n") },
    ],
  }];

  const outputText = await requestOpenAIResponse({
    model: params.model || project.defaultModel || "gpt-4.1-mini",
    provider,
    apiKey,
    baseUrl,
    generation,
    instructions,
    input,
    maxOutputTokens: params.maxOutputTokens || 800,
    _logCtx: { projectId: project.id, runId: params.run?.id, branchId: params.run?.branchId, chatId: params.run?.chatId, step: "workflow_subagent" },
  });

  return {
    model: params.model || project.defaultModel || "gpt-4.1-mini",
    subagentIndex: params.subagentIndex || 1,
    resultText: outputText,
    resultSummary: summarizeReply(outputText, 600),
    maxSubagentsPerRun: params.maxSubagentsPerRun || 3,
  };
}

async function executeWorkflowAgentLoop(project, params = {}) {
  const run = params.run || {};
  const stateJson = params.stateJson && typeof params.stateJson === "object" ? params.stateJson : {};
  const inputJson = params.inputJson && typeof params.inputJson === "object" ? params.inputJson : {};
  const rawMessages = Array.isArray(params.messages) ? params.messages : [];

  // Build input messages: use real conversation history if available, otherwise build from context
  let inputMessages;
  if (rawMessages.length > 0) {
    // Pass only user messages to the loop — assistant messages contain prior "I will do X"
    // promises that confuse the loop model about what's already done vs. pending.
    const userMessages = rawMessages
      .filter((m) => m.role === "user")
      .slice(-5)
      .map((m) => ({
        role: "user",
        content: [{ type: "input_text", text: String(m.contentText || "").trim() }],
      }))
      .filter((m) => m.content[0].text);

    inputMessages = userMessages.length > 0
      ? userMessages
      : [{ role: "user", content: [{ type: "input_text", text: "Execute the task." }] }];
  } else {
    const contextLines = [
      stateJson && Object.keys(stateJson).length ? `Workflow state:\n${JSON.stringify(stateJson, null, 2)}` : "",
      inputJson && Object.keys(inputJson).length ? `Node input:\n${JSON.stringify(inputJson, null, 2)}` : "",
    ].filter(Boolean);
    const userContent = [
      "Execute the task using the available tools. Collect all needed information before giving a final answer.",
      ...contextLines,
    ].join("\n\n");
    inputMessages = [{ role: "user", content: [{ type: "input_text", text: userContent }] }];
  }

  const laneDispatch = resolveWorkflowLaneDispatch({
    ...params,
    run,
    messages: rawMessages,
    workflowState: stateJson,
  });
  const { provider, apiKey, baseUrl, generation } = extractApiSettings(project);

  if (laneDispatch.executionBackend === "blocked") {
    const finalText = "Нужно уточнение от пользователя перед выполнением этой ветки workflow.";
    return {
      finalText,
      resultSummary: summarizeReply(finalText, 600),
      succeeded: false,
      exitReason: "clarification_required",
      failureSummary: finalText,
      iterations: 0,
      toolCallLog: [],
      executionBackend: laneDispatch.executionBackend,
      laneDispatch,
    };
  }

  if (laneDispatch.executionBackend === "sdk" && provider !== "ollama") {
    const sdkMessages = normalizeSdkMessages(rawMessages, inputMessages);
    const runId = run.id;
    reportActivity(runId, `⚙ Запускаю Agents SDK (${laneDispatch.lane || "general"})...`);

    const sdkResult = laneDispatch.executionStrategy === "decompose"
      ? await executeDecompositionPlan(run, project, laneDispatch, sdkMessages)
      : await runProjectAgent({
          run,
          project,
          lane: laneDispatch.lane || "general",
          messages: sdkMessages,
        });

    return buildSdkExecutionResult(laneDispatch, sdkResult);
  }

  if (!isOpenAICompatibleProvider(provider)) {
    throw new Error(`Unsupported API provider for agent loop: ${provider}. Use openai, lmstudio or ollama.`);
  }
  if (!apiKey) {
    throw new Error("Project API key is not configured.");
  }

  const instructionParts = [
    params.systemPrompt || "You are an autonomous agent. Use the available tools to complete the task. Think step by step.",
    [
      "Runtime context:",
      `  projectId: "${run.projectId || ""}"`,
      `  chatId: "${run.chatId || ""}"`,
      `  branchId: "${run.branchId || ""}"`,
    ].join("\n"),
  ];

  // Build tool catalog and inject server+tool details into instructions
  const wfToolCatalog = await listToolsForProject(project);
  const allEnabledWfServers = getAllMcpServers(project).filter((s) => s.enabled !== false);
  const nonSystemWfServers = allEnabledWfServers.filter(
    (s) => !["system-scheduled-jobs", "system-browser", "system-summary", "system-rag"].includes(s.name) && s.name !== "filesystem",
  );
  if (nonSystemWfServers.length) {
    const serverBlocks = nonSystemWfServers.map((s) => {
      const lines = [`### ${s.name}${s.sourceAdapterName ? ` (adapter: ${s.sourceAdapterName})` : ""}`];
      if (s.contextHint) lines.push(`Scope: ${String(s.contextHint).trim()}`);
      const serverTools = wfToolCatalog.filter(
        (t) => t.serverName === s.name && t.toolName !== "__connection_error__",
      );
      if (serverTools.length) {
        lines.push("Available tools:");
        serverTools.forEach((t) => {
          const desc = String(t.description || "").split("\n")[0].trim().slice(0, 160);
          const schema = t.inputSchema || t.inputSchemaSummary || {};
          const required = Array.isArray(schema.required) ? schema.required : [];
          const props = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
          const paramStr = Object.entries(props).map(([k, v]) => {
            const req = required.includes(k) ? " (required)" : "";
            return `    - ${k}${req}: ${String(v.description || v.type || "").slice(0, 80)}`;
          }).join("\n");
          lines.push(`  - ${t.toolName}: ${desc}${paramStr ? `\n${paramStr}` : ""}`);
        });
      }
      return lines.join("\n");
    });
    instructionParts.push("## Project MCP Servers\n" + serverBlocks.join("\n\n"));
  }

  const wfContextHints = allEnabledWfServers
    .filter((s) => s.contextHint && String(s.contextHint).trim())
    .map((s) => `- [${s.name}]: ${String(s.contextHint).trim()}`);
  if (wfContextHints.length) {
    instructionParts.push("## MCP Server Constraints\nFollow these rules strictly:\n" + wfContextHints.join("\n"));
  }

  instructionParts.push(
    "When the required actions are actually complete, stop calling tools and finish by outputting TASK_COMPLETE. "
    + "You may include a short plain-text result summary together with TASK_COMPLETE, but do not continue looping after the work is done."
  );

  const instructions = instructionParts.join("\n\n");

  const runId = params.run?.id;
  reportActivity(runId, "⚙ Запускаю агент-цикл...");

  const result = await runAgentLoop({
    model: params.model || project.defaultModel || "gpt-4.1-mini",
    provider,
    apiKey,
    baseUrl,
    generation,
    instructions,
    inputMessages,
    project,
    allowedTools: params.allowedTools || null,
    maxIterations: params.maxIterations || 5,
    maxOutputTokens: params.maxOutputTokens || 4096,
    _logCtx: { projectId: project.id, runId, branchId: params.run?.branchId, chatId: params.run?.chatId, step: "workflow_agent_loop" },
    onActivity: (msg) => reportActivity(runId, msg),
  });

  return {
    finalText: result.finalText,
    resultSummary: summarizeReply(result.finalText, 600),
    succeeded: result.succeeded,
    exitReason: result.exitReason || null,
    failureSummary: result.failureSummary || null,
    iterations: result.iterations,
    toolCallLog: result.toolCallLog,
    executionBackend: laneDispatch.executionBackend,
    laneDispatch,
  };
}

async function executeWorkflowRouter(project, params = {}) {
  const { provider, apiKey, baseUrl, generation } = extractApiSettings(project);
  if (!isOpenAICompatibleProvider(provider)) {
    throw new Error(`Unsupported API provider for llm_router: ${provider}. Use openai, lmstudio or ollama.`);
  }
  if (!apiKey) {
    throw new Error("Project API key is not configured.");
  }

  const run = params.run || {};
  const stateJson = params.stateJson && typeof params.stateJson === "object" ? params.stateJson : {};
  const inputJson = params.inputJson && typeof params.inputJson === "object" ? params.inputJson : {};
  const rawMessages = Array.isArray(params.messages) ? params.messages : [];

  // Prefer real conversation messages so the router sees what the user actually wrote.
  // Fall back to workflow state JSON only if no messages available.
  let inputMessages;
  if (rawMessages.length > 0) {
    inputMessages = rawMessages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-6)
      .map((m) => ({
        role: m.role,
        content: [{ type: m.role === "user" ? "input_text" : "output_text", text: String(m.contentText || "").trim() }],
      }))
      .filter((m) => m.content[0].text);
  }

  if (!inputMessages || !inputMessages.length) {
    const contextLines = [
      inputJson && Object.keys(inputJson).length ? `Task context:\n${JSON.stringify(inputJson, null, 2)}` : "",
      stateJson && Object.keys(stateJson).length ? `Workflow state:\n${JSON.stringify(stateJson, null, 2)}` : "",
    ].filter(Boolean);
    const userContent = contextLines.length
      ? contextLines.join("\n\n")
      : "Choose the appropriate execution path based on the conversation context.";
    inputMessages = [{ role: "user", content: [{ type: "input_text", text: userContent }] }];
  }

  reportActivity(run.id, "⚙ Выбираю маршрут выполнения...");

  return await runLlmRouter({
    model: project.defaultModel || "gpt-4.1-mini",
    provider,
    apiKey,
    baseUrl,
    generation,
    prompt: params.prompt || "",
    routes: params.routes || [],
    inputMessages,
    _logCtx: { projectId: project.id, runId: run.id, branchId: run.branchId, chatId: run.chatId, step: "llm_router" },
  });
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
  const { provider, apiKey, baseUrl, generation } = extractApiSettings(project);

  if (!isOpenAICompatibleProvider(provider)) {
    throw new Error(`Unsupported API provider: ${provider}. Use openai, lmstudio or ollama.`);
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
    provider,
    apiKey,
    baseUrl,
    generation,
    instructions,
    input: validationInput,
    maxOutputTokens: Math.min(run.maxTokens || project.defaultMaxTokens || 1200, 1600),
    _logCtx: { projectId: run.projectId, runId: run.id, branchId: run.branchId, chatId: run.chatId, step: "validation" },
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
  const executionPlan = resolveExecutionPlan(run, project);
  const workflowTaskAdapter = createWorkflowTaskAdapter({
    apiPatch,
    apiPost,
  });
  const workflowRuntime = createWorkflowRuntime({
    executionPlan,
    run,
    project,
    apiPost,
    apiPatch,
    handlers: createWorkflowNodeHandlers(),
    taskAdapter: workflowTaskAdapter,
    mcpInvoker: callToolForProject,
    subagentInvoker: executeWorkflowSubagent,
    agentLoopInvoker: executeWorkflowAgentLoop,
    routerInvoker: executeWorkflowRouter,
  });
  const executionContext = createWorkerExecutionContext({
    apiGet,
    apiPatch,
    apiPost,
    applyTaskStepUpdate,
    buildTaskStateAuditBlock,
    buildTaskStepAuditBlock,
    deriveTaskStateHeuristics,
    executeWorkflowPrelude,
    executeWorkflowTail,
    executeWorkflowValidationRoute,
    extractTaggedBlock,
    generateAssistantReply,
    normalizeCurrentStep,
    normalizeTaskState,
    parseTaskStateBlock,
    parseTaskStepUpdateBlock,
    replyLooksLikePlanOnly,
    shouldRunValidation,
    stripTaskStateBlock,
    summarizeReply,
    validateAssistantResult,
  });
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
    workerPhase: executionPlan.engine === "workflow" ? "workflow_runtime" : "running",
  });

  // If the workflow has no planning node but the task is still in planning stage,
  // advance it to execution immediately so the model doesn't wait for confirmation.
  const hasPlanNode = executionPlan.engine === "workflow"
    ? (executionPlan.workflowGraph?.nodes || []).some((n) => String(n.stage || "").trim() === "planning")
    : true;
  if (!hasPlanNode && run.task?.stage === "planning") {
    await apiPatch(`/tasks/${run.task.id}`, {
      stage: "execution",
      status: "active",
      expectedAction: "agent_execute",
      currentStep: "Execute the task directly.",
    }).catch(() => {});
    run.task.stage = "execution";
    run.task.expectedAction = "agent_execute";
  }

  if (workflowRuntime.isEnabled()) {
    await workflowRuntime.begin({
      initialTaskStage: run.task?.stage || "execution",
      initialExpectedAction: run.task?.expectedAction || "",
    });
  }

  const replyLifecycle = await executeReplyLifecycle({
    run,
    project,
    executionPlan,
    workflowRuntime,
    context: executionContext,
  });

  if (replyLifecycle?.paused) {
    return;
  }

  const {
    messages,
    parsedTaskStepUpdate,
    preludeRouteOutcome,
    reply,
    taskAuditSource,
    taskState,
    taskStateAuditText,
    taskStepAuditText,
    validationNeeded,
    workflowPromptNodeKey,
  } = replyLifecycle;

  let validationOutcome = null;
  let workflowTailOutcome = null;
  let validationRouteOutcome = null;
  if (validationNeeded) {
    await prepareTaskForValidation({
      run,
      reply,
      context: executionContext,
    });

    const workflowRunResult = await executeWorkflowRun({
      workflowRuntime,
      run,
      executionPlan,
      taskState,
      reply,
      validationNeeded,
      project,
      messages,
      preludeRouteOutcome,
      context: executionContext,
    });
    validationOutcome = workflowRunResult.validationOutcome;
    validationRouteOutcome = workflowRunResult.validationRouteOutcome;
    workflowTailOutcome = workflowRunResult.workflowTailOutcome;

    await apiPatch(`/runs/${run.id}/audit`, {
      taskStateAuditText,
      taskStepAuditText: `${taskStepAuditText}\n\n${validationOutcome.validationAuditText}`.trim().slice(0, 4000),
      taskAuditSource: `${taskAuditSource}+${validationOutcome.validationSource}`.slice(0, 80),
    });
  }

  const taskSyncResult = await syncTaskAfterRun({
    run,
    runId,
    reply,
    taskState,
    validationOutcome,
    workflowTailOutcome,
    parsedTaskStepUpdate,
    context: executionContext,
  });

  const finalTaskStage = taskSyncResult.finalTaskStage;
  const finishPathResult = await executeDoneFinishPath({
    workflowRuntime,
    executionPlan,
    run,
    finalTaskStage,
    validationOutcome,
    validationNeeded,
    validationRouteOutcome,
    workflowPromptNodeKey,
    summarizeReply,
    reply,
  });
  const finishNode = finishPathResult.finishNode;

  await finalizeRunLifecycle({
    runId,
    run,
    workflowRuntime,
    finishNode,
    workflowTailOutcome,
    finalTaskStage,
    validationOutcome,
    reply,
    context: executionContext,
  });
}

async function loop() {
  for (;;) {
    const result = await redis.brpop(runQueueName, ragQueueName, 0);
    const queueName = result?.[0];
    const payload = result?.[1];
    if (!payload) {
      continue;
    }

    if (queueName === ragQueueName) {
      let parsed;
      try {
        parsed = JSON.parse(payload);
        console.log(`worker received rag job: ${payload}`);
        await runRagIndexJob(parsed.sourceId);
      } catch (error) {
        console.error("worker rag job failed", error);
        if (parsed?.sourceId) {
          try {
            await apiPost(`/rag/sources/${parsed.sourceId}/complete`, {
              errorText: error.message,
            });
          } catch (patchError) {
            console.error("worker failed to patch rag source status", patchError);
          }
        }
      }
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
          const failedRun = await apiGet(`/runs/${parsed.runId}`).catch(() => null);
          if (failedRun?.taskId) {
            await apiPatch(`/tasks/${failedRun.taskId}`, {
              status: "failed",
              stage: "failed",
              currentStep: "Run failed. Resolve the error before retrying.",
              expectedAction: "investigate_run_failure",
              resultSummary: String(error.message || "Run failed").slice(0, 1200),
            }).catch(() => {});
          }
        } catch (patchError) {
          console.error("worker failed to patch run status", patchError);
        }
      }
    } finally {
      if (parsed?.runId) {
        fetch(`${apiBaseUrl}/runs/${parsed.runId}/activity`, {
          method: "DELETE",
          headers: internalApiHeaders(),
        }).catch(() => {});
      }
    }
  }
}

setInterval(() => {
  console.log("worker heartbeat");
}, intervalMs);

// ── wait_condition poll check ─────────────────────────────────────────────────

async function processPollCheck(runId) {
  const raw = await redisPoll.get(`run:${runId}:poll_state`);
  if (!raw) {
    console.warn("[poll_check] no poll state for run %s — removing from queue", runId);
    await redisPoll.zrem(POLL_QUEUE_KEY, runId);
    return;
  }

  let pollState;
  try { pollState = JSON.parse(raw); } catch {
    await redisPoll.zrem(POLL_QUEUE_KEY, runId);
    return;
  }

  const {
    projectId,
    executionId,
    nodeKey,
    nextNodeKey,
    stateJson,
    pollConfig,
    startedAt,
    attemptCount = 0,
  } = pollState;

  const intervalMs = (pollConfig.intervalSeconds || 30) * 1000;
  const timeoutMs  = (pollConfig.timeoutSeconds  || 600) * 1000;
  const elapsed    = Date.now() - (startedAt || Date.now());

  reportActivity(runId, `⏳ Ожидание… (попытка ${attemptCount + 1}, прошло ${Math.round(elapsed / 1000)}s)`);

  // ── Timeout check ──────────────────────────────────────────────────────────
  if (elapsed > timeoutMs) {
    console.log("[poll_check] run %s timed out after %ds", runId, Math.round(elapsed / 1000));
    await redisPoll.del(`run:${runId}:poll_state`);
    await redisPoll.zrem(POLL_QUEUE_KEY, runId);
    await apiPatch(`/runs/${runId}/status`, {
      status: "failed",
      workerPhase: "failed",
      errorText: `wait_condition: timeout after ${Math.round(elapsed / 1000)}s waiting for ${nodeKey}`,
    }).catch(() => {});
    return;
  }

  // ── Load project for MCP calls ─────────────────────────────────────────────
  let project;
  try {
    project = await apiGet(`/projects/${projectId}`);
  } catch (err) {
    console.error("[poll_check] failed to load project %s: %s", projectId, err.message);
    // Reschedule
    await redisPoll.zadd(POLL_QUEUE_KEY, Date.now() + intervalMs, runId);
    return;
  }

  // ── Call poll tool ────────────────────────────────────────────────────────
  const { resolveNodeConfigTemplates } = require("./workflow-node-config");
  const templateState = { workflow: { state: stateJson || {} } };
  const resolvedPollArgs = resolveNodeConfigTemplates(pollConfig.args || {}, templateState);

  let pollResult = {};
  let pollResultText = "";
  let pollOk = true;
  try {
    const outcome = await callToolForProject(
      project,
      pollConfig.server,
      pollConfig.tool,
      resolvedPollArgs,
    );
    pollResultText = outcome.resultSummary || "";
    pollResult = parsePollToolResult(pollResultText);
    pollOk = !outcome.result?.isError;
    console.log("[poll_check] run=%s tool=%s/%s ok=%s", runId, pollConfig.server, pollConfig.tool, pollOk);
  } catch (err) {
    console.error("[poll_check] poll tool error for run %s: %s", runId, err.message);
    // Reschedule on tool error
    pollState.attemptCount = attemptCount + 1;
    await redisPoll.set(`run:${runId}:poll_state`, JSON.stringify(pollState), "EX", POLL_STATE_TTL);
    await redisPoll.zadd(POLL_QUEUE_KEY, Date.now() + intervalMs, runId);
    return;
  }

  // ── Evaluate condition ────────────────────────────────────────────────────
  let conditionMet = false;
  let conditionFailed = false;
  let conditionReason = "";

  if (pollConfig.checkPrompt) {
    // LLM judge mode
    try {
      const { verdict, reason } = await askLlmPollJudge({
        project,
        pollResultText: pollResultText || JSON.stringify(pollResult),
        stateJson: stateJson || {},
        checkPrompt: pollConfig.checkPrompt,
        model: pollConfig.judgeModel,
      });
      conditionReason = reason;
      reportActivity(runId, `⏳ Проверка: ${verdict}${reason ? " — " + reason : ""}`);
      console.log("[poll_check] run=%s llm_judge verdict=%s reason=%s", runId, verdict, reason);
      if (verdict === "READY")  conditionMet    = true;
      if (verdict === "FAILED") conditionFailed = true;
    } catch (err) {
      console.error("[poll_check] llm judge failed for run %s: %s — will retry", runId, err.message);
      // Treat judge error as NOT_READY, reschedule
    }
  } else {
    // Legacy mechanical conditions
    if (pollConfig.failCondition && evaluatePollCondition(pollResult, pollConfig.failCondition)) {
      conditionFailed = true;
    } else if (pollOk && evaluatePollCondition(pollResult, pollConfig.condition)) {
      conditionMet = true;
    }
  }

  if (conditionFailed) {
    console.log("[poll_check] run %s hit FAIL condition at node %s: %s", runId, nodeKey, conditionReason);
    await redisPoll.del(`run:${runId}:poll_state`);
    await redisPoll.zrem(POLL_QUEUE_KEY, runId);
    await apiPatch(`/runs/${runId}/status`, {
      status: "failed",
      workerPhase: "failed",
      errorText: `wait_condition: fail condition met at node ${nodeKey}${conditionReason ? " — " + conditionReason : ""}`,
    }).catch(() => {});
    return;
  }

  if (conditionMet) {
    console.log("[poll_check] run %s SUCCEEDED at node %s → resuming from %s", runId, nodeKey, nextNodeKey);

    // Patch workflow execution to set resumeFromNodeKey in stateJson
    if (executionId) {
      await apiPatch(`/task-workflows/executions/${executionId}`, {
        currentNodeKey: nextNodeKey || null,
        stateJson: {
          ...(stateJson || {}),
          resumeFromNodeKey: nextNodeKey,
          waitConditionResult: {
            nodeKey,
            pollResult,
            succeededAt: new Date().toISOString(),
          },
        },
      }).catch((e) => console.warn("[poll_check] failed to patch execution: %s", e.message));
    }

    // Store resume context in Redis for processRun to pick up
    await redisPoll.set(
      `run:${runId}:resume`,
      JSON.stringify({
        resumeFromNodeKey: nextNodeKey,
        stateJson: {
          ...(stateJson || {}),
          waitConditionResult: { nodeKey, pollResult, succeededAt: new Date().toISOString() },
        },
      }),
      "EX",
      300,
    );

    // Clean up poll state
    await redisPoll.del(`run:${runId}:poll_state`);
    await redisPoll.zrem(POLL_QUEUE_KEY, runId);

    // Re-enqueue the run as a normal run.process job
    await redisPoll.lpush(runQueueName, JSON.stringify({ type: "run.process", runId }));
    return;
  }

  // ── Not yet — reschedule ──────────────────────────────────────────────────
  console.log("[poll_check] run %s not ready yet (attempt %d), next check in %ds", runId, attemptCount + 1, pollConfig.intervalSeconds || 30);
  pollState.attemptCount = attemptCount + 1;
  await redisPoll.set(`run:${runId}:poll_state`, JSON.stringify(pollState), "EX", POLL_STATE_TTL);
  await redisPoll.zadd(POLL_QUEUE_KEY, Date.now() + intervalMs, runId);
}

async function tickPollChecks() {
  try {
    const now = Date.now();
    const dueRunIds = await redisPoll.zrangebyscore(POLL_QUEUE_KEY, 0, now);
    if (dueRunIds.length > 0) {
      console.log("[poll_check] tick: found %d due items", dueRunIds.length);
    }
    for (const runId of dueRunIds) {
      // Temporarily remove from sorted set to prevent double-processing;
      // processPollCheck will re-add if not done.
      await redisPoll.zrem(POLL_QUEUE_KEY, runId);
      processPollCheck(runId).catch((err) =>
        console.error("[poll_check] uncaught error for run %s: %s", runId, err?.message, err?.stack)
      );
    }
  } catch (err) {
    console.error("[poll_check] tick error:", err.message, err?.stack);
  }
}

async function tickScheduledJobs() {
  try {
    const response = await apiGet("/scheduled-jobs/due");
    const jobs = response?.items || [];
    for (const job of jobs) {
      try {
        console.log(`[scheduler] firing job ${job.id} "${job.name}"`);
        const target = job.targetJson || {};
        if (target.type !== "run") {
          console.warn(`[scheduler] job ${job.id} has unsupported targetJson.type: ${target.type}`);
          continue;
        }
        const chatId = job.chatId || target.chatId;
        const branchId = job.branchId || target.branchId;
        if (!chatId || !branchId) {
          throw new Error(`Job missing chatId/branchId — re-create it and include the current chat/branch IDs in targetJson.`);
        }
        await apiPost("/messages", {
          branchId,
          role: "user",
          contentText: target.prompt || "",
        });
        console.log(`[scheduler] created user message in branch ${branchId}`);
        const run = await apiPost("/runs", {
          projectId: job.projectId,
          chatId,
          branchId,
          prompt: target.prompt || "",
          ...(target.taskId ? { taskId: target.taskId } : {}),
        });
        await apiPatch(`/scheduled-jobs/${job.id}/fired`, {
          lastRunId: run.id,
        });
      } catch (jobError) {
        console.error(`[scheduler] job ${job.id} "${job.name}" failed:`, jobError.message, jobError.stack?.split('\n')[1] || '');
        await apiPatch(`/scheduled-jobs/${job.id}/failed`, {
          errorText: jobError.message,
        }).catch(() => {});
      }
    }
  } catch (err) {
    console.error("[scheduler] tick error:", err.message);
  }
}

setInterval(tickScheduledJobs, 30_000);
tickScheduledJobs();

setInterval(tickPollChecks, 10_000);
tickPollChecks();

loop().catch((error) => {
  console.error("worker fatal error", error);
  process.exit(1);
});
