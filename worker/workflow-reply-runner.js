async function executeReplyLifecycle({
  run,
  project,
  executionPlan,
  workflowRuntime,
  context,
}) {
  const {
    apiGet,
    apiPatch,
    apiPost,
    buildTaskStateAuditBlock,
    buildTaskStepAuditBlock,
    executeWorkflowPrelude,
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
  } = context;

  const messagesResponse = await apiGet(`/messages?branchId=${run.branchId}`);
  const messages = messagesResponse.items || [];

  // Run workflow prelude FIRST (router → agent_loop → ...) so results are available to the model.
  const preludeRouteOutcome = await executeWorkflowPrelude(workflowRuntime, {
    run,
    taskState: null,
    reply: null,
    validationNeeded: false,
    messages,
  });
  const workflowPromptNodeKey = preludeRouteOutcome.promptNodeKey || "";

  const replyPayload = await generateAssistantReply(run, messages, project, {
    preludeRouteOutcome,
  });
  const rawReply = replyPayload.rawReply;
  const parsedTaskState = parseTaskStateBlock(rawReply);
  const parsedTaskStepUpdate = parseTaskStepUpdateBlock(rawReply);
  const rawTaskStateBlock = extractTaggedBlock(rawReply, "TASK_STATE");
  const rawTaskStepUpdateBlock = extractTaggedBlock(rawReply, "TASK_STEP_UPDATE");
  const reply = stripTaskStateBlock(rawReply);
  const taskState = normalizeTaskState(parsedTaskState, reply);

  const hasPlanNode = executionPlan?.engine === "workflow"
    ? (executionPlan.workflowGraph?.nodes || []).some((n) => String(n.stage || "").trim() === "planning")
    : true;

  if (hasPlanNode && run.task?.stage === "planning" && taskState.stage !== "blocked" && replyLooksLikePlanOnly(reply)) {
    taskState.stage = "planning";
    taskState.expectedAction = "user_confirm_plan";
    taskState.currentStep = normalizeCurrentStep(
      taskState.currentStep,
      "Review the proposed plan and confirm before execution."
    );
  }

  const taskAuditSource = parsedTaskState ? "model" : "fallback";
  const workflowAuditText = executionPlan.engine === "workflow"
    ? [
        "[WORKFLOW_EXECUTION]",
        `engine: ${executionPlan.engine}`,
        `definition_id: ${executionPlan.workflowDefinitionId || "none"}`,
        `definition_name: ${executionPlan.workflowDefinitionName || "none"}`,
        `version_id: ${executionPlan.workflowVersionId || "none"}`,
        `version_no: ${executionPlan.workflowVersionNo || "none"}`,
        `start_node: ${executionPlan.startNodeKey || "none"}`,
        "[/WORKFLOW_EXECUTION]",
      ].join("\n")
    : "";

  const taskStateAuditText = rawTaskStateBlock || buildTaskStateAuditBlock(taskState);
  const taskStepAuditText = [
    workflowAuditText,
    rawTaskStepUpdateBlock || buildTaskStepAuditBlock(parsedTaskStepUpdate),
    replyPayload.mcpAuditText || "",
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 4000);
  const hasValidationNode = executionPlan?.engine === "workflow"
    ? (executionPlan.workflowGraph?.nodes || []).some((n) => n.type === "validation_stage" || String(n.stage || "").trim() === "validation")
    : true;
  const validationNeeded = !!run.taskId && hasValidationNode && shouldRunValidation(taskState, reply);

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
      return {
        paused: true,
      };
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
    contentText: reply,
  });

  return {
    messages,
    parsedTaskStepUpdate,
    preludeRouteOutcome,
    reply,
    replyPayload,
    summarizeReply,
    taskAuditSource,
    taskState,
    taskStateAuditText,
    taskStepAuditText,
    validationNeeded,
    workflowPromptNodeKey,
  };
}

module.exports = {
  executeReplyLifecycle,
};
