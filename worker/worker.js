const Redis = require("ioredis");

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

  if (preferences.workingRules) {
    blocks.push(`Working rules:\n${preferences.workingRules}`);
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

function buildInstructions(run, project) {
  const parts = [];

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

  parts.push("Reply as the project assistant. Be concrete, helpful, and implementation-oriented.");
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

async function generateAssistantReply(run, messages) {
  const project = await apiGet(`/projects/${run.projectId}`);
  const { provider, apiKey } = extractApiSettings(project);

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

  const instructions = buildInstructions(run, project);

  return await requestOpenAIResponse({
    model: run.model || project.defaultModel || "gpt-4.1-mini",
    apiKey,
    instructions,
    input,
    maxOutputTokens: run.maxTokens || project.defaultMaxTokens || undefined
  });
}

async function processRun(runId) {
  const run = await apiGet(`/runs/${runId}`);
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
  const rawReply = await generateAssistantReply(run, messages);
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
  const taskStepAuditText = rawTaskStepUpdateBlock || buildTaskStepAuditBlock(parsedTaskStepUpdate);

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

  if (run.taskId) {
    await apiPatch(`/runs/${run.id}/status`, {
      status: "running",
      workerPhase: "updating_task",
    });
    await applyTaskStepUpdate(run.task, parsedTaskStepUpdate, reply);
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
