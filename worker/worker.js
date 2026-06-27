const Redis = require("ioredis");
const {
  callToolForProject,
  getAllMcpServers,
  getProjectMcpServers,
  listToolsForProject,
} = require("./mcp-runtime");
const { runAgentLoop } = require("./workflow-agent-loop");
const { runLlmRouter } = require("./workflow-router");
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
} = require("./workflow-finish-helper");
const {
  createWorkerExecutionContext,
} = require("./worker-execution-context");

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
    const text = await response.text().catch(() => "");
    throw new Error(`POST ${path} failed with ${response.status}: ${text.slice(0, 300)}`);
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
  } = params;
  const startNodeKey = runtime.executionPlan.startNodeKey;

  const routeResult = await executeWorkflowRoute({
    runtime,
    startNodeKey,
    initialContext: {
      startNodeKey,
      taskStage: run.task?.stage || "planning",
      expectedAction: run.task?.expectedAction || "",
      taskTitle: run.task?.title || "",
      replySummary: summarizeReply(reply, 800),
      normalizedTaskState: taskState,
      validationNeeded,
    },
    maxSteps: 4,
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
          config,
        });

        const nodeExecution = await routeRuntime.enterNode(node, {
          taskStage: context.taskStage,
        }, { fromNodeKey: previousNodeKey });

        await routeRuntime.completeNode(nodeExecution, node, {
          chosenEdgeKey: routerResult.chosenEdgeKey,
          reasoning: routerResult.reasoning,
        }, {
          nextNodeKey: routerResult.resolvedNextKey || null,
          stateJson: {
            ...routeRuntime.state.stateJson,
            [routerResult.storeAs]: {
              edgeKey: routerResult.chosenEdgeKey,
              reasoning: routerResult.reasoning,
            },
          },
        });

        return {
          nextNodeKey: routerResult.resolvedNextKey || null,
          contextPatch: {
            routerDecision: routerResult.chosenEdgeKey,
          },
          stop: false,
        };
      },
      agent_loop: async ({ runtime: routeRuntime, node, context, previousNodeKey }) => {
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const loopResult = await routeRuntime.executeAgentLoopNode(node, {
          inputJson: {
            taskStage: context.taskStage,
            taskTitle: context.taskTitle,
          },
          stateJson: routeRuntime.state.stateJson,
          config,
          messages: messages || [],
        });

        const storeAs = String(config.storeAs || "agentLoopResult").trim() || "agentLoopResult";
        const nodeExecution = await routeRuntime.enterNode(node, {}, { fromNodeKey: previousNodeKey });
        const nextNodeKey = routeRuntime.resolveNextNodeKey(node.key, {
          ...routeRuntime.state.stateJson,
          [storeAs]: loopResult,
        });

        await routeRuntime.completeNode(nodeExecution, node, {
          finalText: loopResult.finalText,
          iterations: loopResult.iterations,
          toolCallCount: loopResult.toolCallLog?.length || 0,
        }, {
          nextNodeKey: nextNodeKey || null,
          stateJson: {
            ...routeRuntime.state.stateJson,
            [storeAs]: loopResult,
          },
        });

        return {
          nextNodeKey: nextNodeKey || null,
          contextPatch: {
            agentLoopResult: loopResult.finalText,
            promptNodeKey: nextNodeKey || null,
          },
          stop: !nextNodeKey || runtime.getNodeByKey(nextNodeKey)?.type === "llm_prompt",
        };
      },
      llm_prompt: async ({ runtime: routeRuntime, node, context, previousNodeKey }) => {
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
            },
            fromNodeKey: previousNodeKey,
            stateJson: {
              taskState: context.normalizedTaskState,
              validationNeeded: context.validationNeeded,
            },
          },
        }]);

        return {
          nextNodeKey: "",
          contextPatch: {
            promptNodeKey: node.key,
          },
          stop: true,
        };
      },
    },
  });

  return {
    promptNodeKey: routeResult.context.promptNodeKey || "",
    startNodeKey,
    context: routeResult.context,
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
  const executionPlan = options.executionPlan || null;
  const workflowGraph = executionPlan?.workflowGraph || null;
  const workflowActive = executionPlan?.engine === "workflow";
  const hasTask = Boolean(run?.taskId);
  const hasPlanNode = workflowGraph
    ? workflowGraph.nodes.some((n) => String(n.stage || "").trim() === "planning")
    : hasTask; // only assume planning when there's a task and no workflow graph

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

  const nowIso = new Date().toISOString();
  const in5min = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const in1h = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  parts.push(
    "Platform capability — scheduled jobs:\n"
    + "You have access to the system-scheduled-jobs MCP server which lets you create, list, update, and delete scheduled jobs.\n"
    + "Use it when the user asks to run something on a schedule, at a specific time, or periodically.\n"
    + "\n"
    + "Platform capability — project filesystem:\n"
    + "You have access to the 'filesystem' MCP server for reading and writing files in the project workspace.\n"
    + "Key tools (use EXACTLY these tool names):\n"
    + "  - write_file(path, content) — create or overwrite a file. path is relative to workspace root.\n"
    + "  - read_text_file(path) — read a file as text.\n"
    + "  - list_directory(path) — list directory contents. Use '.' or '' for the root.\n"
    + "  - directory_tree(path) — recursive directory listing.\n"
    + "  - create_directory(path) — create a directory.\n"
    + "  - edit_file(path, edits) — make targeted edits to an existing file.\n"
    + "  - search_files(path, pattern) — search for files by name pattern.\n"
    + "  - move_file(source, destination) — move or rename a file.\n"
    + "IMPORTANT: NEVER call 'run', 'execute', or any other tool that does not exist in this list. "
    + "To create a file, always use write_file. To read, always use read_text_file.\n"
    + "\n"
    + "Platform capability — web browser:\n"
    + "You have access to the system-browser MCP server with headless Chrome tools:\n"
    + "  - web_search(query, max_results?) — search the web via DuckDuckGo, returns titles/URLs/snippets.\n"
    + "  - browser_open(url, wait_for?, max_chars?) — open any URL and read its full text content.\n"
    + "  - browser_screenshot(url, full_page?) — take a screenshot of a webpage.\n"
    + "  - browser_extract_links(url, filter?, max_links?) — extract all links from a page.\n"
    + "Use these when the user asks about current events, wants to search the internet, needs to read a webpage, or asks for information that may have changed since your training.\n"
    + "\n"
    + "Platform capability — context summarization:\n"
    + "You have access to the system-summary MCP server with two tools:\n"
    + "  - summarize_messages(projectId, branchId, limit?, instructions?) — compresses recent conversation history into a short summary.\n"
    + "  - summarize_text(projectId, text, instructions?, maxTokens?) — compresses any arbitrary text.\n"
    + "Use these when the conversation is getting long, when the user asks to summarize the chat, or when you need to compress context before further processing.\n"
    + "\n"
    + "Current runtime context (use these exact values in tool arguments):\n"
    + `  projectId: "${run.projectId}"\n`
    + `  chatId: "${run.chatId || ""}"\n`
    + `  branchId: "${run.branchId || ""}"\n`
    + `  current time (UTC): ${nowIso}\n`
    + `  5 minutes from now: ${in5min}\n`
    + `  1 hour from now: ${in1h}\n`
    + "\n"
    + "Tool reference:\n"
    + "  list_scheduled_jobs(projectId) — list existing scheduled jobs for this project\n"
    + "  create_scheduled_job — schedule a new agent run. Required args:\n"
    + `    projectId: "${run.projectId}"\n`
    + "    name: string — human-readable label\n"
    + "    kind: \"agent-run\"\n"
    + "    scheduleJson — MUST have a flat \"type\" key, one of:\n"
    + `      once in 5 min:    {\"type\":\"once\",\"runAt\":\"${in5min}\"}\n`
    + `      once in 1 hour:   {\"type\":\"once\",\"runAt\":\"${in1h}\"}\n`
    + "      cron weekdays 9am:{\"type\":\"cron\",\"cron\":\"0 9 * * 1-5\"}\n"
    + "      every hour:       {\"type\":\"interval\",\"intervalMs\":3600000}\n"
    + "    WRONG scheduleJson: {\"once\":{...}} or {\"intervalSeconds\":...} — use the flat forms above.\n"
    + "    targetJson — type MUST be the string \"run\", NOT \"command\" or \"script\":\n"
    + `      {\"type\":\"run\",\"prompt\":\"<what the agent should do>\",\"chatId\":\"${run.chatId || ""}\",\"branchId\":\"${run.branchId || ""}\"}\n`
    + "  update_scheduled_job(id, status) — pause/resume/cancel: status = active|paused|cancelled\n"
    + "  delete_scheduled_job(id) — permanently delete\n"
    + "\n"
    + "Rules:\n"
    + "  - Always confirm with the user before creating or modifying a scheduled job.\n"
    + "  - Use the projectId, chatId, branchId from the runtime context above — do not guess or ask the user for them.\n"
    + "  - For 'in N minutes/hours' requests compute runAt from current time above."
  );
  parts.push(
    "MCP tool usage rule:\n"
    + "Before answering any request that involves files, directories, code, external data, scheduled operations, or any action in the project environment — "
    + "first check whether an available MCP tool can fulfil or improve the answer. "
    + "If a suitable MCP tool exists, call it and use its result as the basis for your response. "
    + "Only answer from memory when no relevant MCP tool is available or the question is clearly conceptual.\n"
    + "\n"
    + "CRITICAL — Act without asking permission:\n"
    + "- NEVER ask the user whether to save, write, create, or delete a file. If the user says 'save', 'write to file', 'create file', or similar — do it immediately with the appropriate MCP tool.\n"
    + "- NEVER say 'I will save...' or 'Saving...' without actually calling the tool in the same turn. Text description is NOT a substitute for a tool call.\n"
    + "- If you wrote a file successfully via a tool, confirm it briefly. If you have not called the tool yet, do not claim you did."
  );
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

function buildMcpToolPlannerInstructions(run, project, tools) {
  const nowIso = new Date().toISOString();
  const in5min = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const in1h = new Date(Date.now() + 60 * 60 * 1000).toISOString();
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

async function maybeExecuteMcpTool(run, messages, project, apiKey) {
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
      extraContextBlocks: [
        "MCP runtime note:\nConfigured MCP servers are present, but no tools were available during this run.",
      ],
      auditText: "",
    };
  }

  console.log("[MCP planner] run.projectId=%s run.chatId=%s run.branchId=%s", run.projectId, run.chatId, run.branchId);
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

  // Override context fields the model may have hallucinated with real runtime values.
  if (toolCall.arguments && typeof toolCall.arguments === "object") {
    if ("projectId" in toolCall.arguments) toolCall.arguments.projectId = run.projectId;
    if (toolCall.arguments.targetJson && typeof toolCall.arguments.targetJson === "object") {
      if (!toolCall.arguments.targetJson.chatId) toolCall.arguments.targetJson.chatId = run.chatId || undefined;
      if (!toolCall.arguments.targetJson.branchId) toolCall.arguments.targetJson.branchId = run.branchId || undefined;
    }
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

async function generateAssistantReply(run, messages, project, options = {}) {
  const resolvedProject = project || await apiGet(`/projects/${run.projectId}`);
  const { provider, apiKey } = extractApiSettings(resolvedProject);
  const executionPlan = resolveExecutionPlan(run, resolvedProject);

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

  // If agent_loop ran in prelude, inject its result as context for the model
  const preludeRouteOutcome = options.preludeRouteOutcome || null;
  const agentLoopText = preludeRouteOutcome?.context?.agentLoopResult
    ? String(preludeRouteOutcome.context.agentLoopResult).trim()
    : null;

  const extraContextBlocks = [
    ...buildWorkflowContextBlocks(executionPlan),
    ...(mcpExecution?.extraContextBlocks || []),
    ...(agentLoopText
      ? [`Agent loop result (use this as the basis for your reply, do not repeat research):\n${agentLoopText}`]
      : []),
  ];

  const instructions = buildInstructions(run, resolvedProject, {
    extraContextBlocks,
    executionPlan,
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
    executionPlan,
  };
}

async function executeWorkflowSubagent(project, params = {}) {
  const { provider, apiKey } = extractApiSettings(project);
  if (provider !== "openai") {
    throw new Error(`Unsupported API provider for subagent: ${provider}. Only openai is implemented right now.`);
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
    apiKey,
    instructions,
    input,
    maxOutputTokens: params.maxOutputTokens || 800,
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
  const { provider, apiKey } = extractApiSettings(project);
  if (provider !== "openai") {
    throw new Error(`Unsupported API provider for agent loop: ${provider}. Only openai is implemented.`);
  }
  if (!apiKey) {
    throw new Error("Project API key is not configured.");
  }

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

  const instructions = [
    params.systemPrompt || "You are an autonomous agent. Use the available tools to complete the task. Think step by step.",
    "",
    "Runtime context:",
    `  projectId: "${run.projectId || ""}"`,
    `  chatId: "${run.chatId || ""}"`,
    `  branchId: "${run.branchId || ""}"`,
    "",
    "When you have all the information you need, write your final answer as plain text without calling any more tools.",
  ].join("\n");

  const result = await runAgentLoop({
    model: params.model || project.defaultModel || "gpt-4.1-mini",
    apiKey,
    instructions,
    inputMessages,
    project,
    allowedTools: params.allowedTools || null,
    maxIterations: params.maxIterations || 5,
    maxOutputTokens: params.maxOutputTokens || 4096,
  });

  return {
    finalText: result.finalText,
    resultSummary: summarizeReply(result.finalText, 600),
    iterations: result.iterations,
    toolCallLog: result.toolCallLog,
  };
}

async function executeWorkflowRouter(project, params = {}) {
  const { provider, apiKey } = extractApiSettings(project);
  if (provider !== "openai") {
    throw new Error(`Unsupported API provider for llm_router: ${provider}. Only openai is implemented.`);
  }
  if (!apiKey) {
    throw new Error("Project API key is not configured.");
  }

  const run = params.run || {};
  const stateJson = params.stateJson && typeof params.stateJson === "object" ? params.stateJson : {};
  const inputJson = params.inputJson && typeof params.inputJson === "object" ? params.inputJson : {};

  const contextLines = [
    stateJson && Object.keys(stateJson).length ? `Workflow state:\n${JSON.stringify(stateJson, null, 2)}` : "",
    inputJson && Object.keys(inputJson).length ? `Node input:\n${JSON.stringify(inputJson, null, 2)}` : "",
  ].filter(Boolean);

  const userContent = contextLines.length
    ? contextLines.join("\n\n")
    : "Choose the appropriate execution path based on the conversation context.";

  const inputMessages = [{ role: "user", content: [{ type: "input_text", text: userContent }] }];

  return await runLlmRouter({
    model: project.defaultModel || "gpt-4.1-mini",
    apiKey,
    prompt: params.prompt || "",
    routes: params.routes || [],
    inputMessages,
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

loop().catch((error) => {
  console.error("worker fatal error", error);
  process.exit(1);
});
