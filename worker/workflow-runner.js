async function executeWorkflowRun({
  workflowRuntime,
  run,
  executionPlan,
  taskState,
  reply,
  validationNeeded,
  project,
  messages,
  preludeRouteOutcome,
  context,
}) {
  const {
    apiPatch,
    apiPost,
    executeWorkflowTail,
    executeWorkflowValidationRoute,
    summarizeReply,
    validateAssistantResult,
  } = context;

  const result = {
    workflowPromptNodeKey: "",
    validationOutcome: null,
    validationRouteOutcome: null,
    workflowTailOutcome: null,
  };

  result.preludeRouteOutcome = preludeRouteOutcome || null;
  result.workflowPromptNodeKey = result.preludeRouteOutcome.promptNodeKey || "";

  if (!validationNeeded || !run.taskId) {
    return result;
  }

  await apiPatch(`/runs/${run.id}/status`, {
    status: "running",
    workerPhase: "validating_result",
  });

  result.validationOutcome = await validateAssistantResult(run, project, messages, reply);
  result.validationRouteOutcome = await executeWorkflowValidationRoute(workflowRuntime, {
    run,
    taskState,
    reply,
    validationOutcome: result.validationOutcome,
    fromNodeKey: result.workflowPromptNodeKey || executionPlan.startNodeKey,
  });

  const postValidationState = {
    validationResult: result.validationOutcome.validationResult,
    taskStage: result.validationOutcome.validationResult.verdict === "pass"
      ? "done"
      : result.validationOutcome.validationResult.nextStage,
  };

  const postValidationStartNodeKey = workflowRuntime.isEnabled()
    ? workflowRuntime.resolveNextNodeKey(result.validationRouteOutcome?.validationNodeKey || "", {
        ...workflowRuntime.state.stateJson,
        ...postValidationState,
      })
    : null;

  result.workflowTailOutcome = postValidationStartNodeKey
    ? await executeWorkflowTail(workflowRuntime, {
        startNodeKey: postValidationStartNodeKey,
        fromNodeKey: result.validationRouteOutcome?.validationNodeKey
          || result.validationRouteOutcome?.executionNodeKey
          || result.workflowPromptNodeKey
          || executionPlan.startNodeKey,
        sharedState: postValidationState,
        replySummary: summarizeReply(reply, 1200),
        taskPatchesByStage: {
          done: {
            stage: "done",
            status: "done",
            currentStep: result.validationOutcome.validationResult.currentStep,
            expectedAction: result.validationOutcome.validationResult.expectedAction,
            resultSummary: summarizeReply(
              `Validation passed: ${result.validationOutcome.validationResult.summary}`,
              1200
            ),
          },
          execution: {
            stage: "execution",
            status: "active",
            currentStep: result.validationOutcome.validationResult.currentStep,
            expectedAction: result.validationOutcome.validationResult.expectedAction,
            resultSummary: summarizeReply(
              `Validation failed: ${result.validationOutcome.validationResult.summary}`,
              1200
            ),
          },
          blocked: {
            stage: "blocked",
            status: "blocked",
            currentStep: result.validationOutcome.validationResult.currentStep,
            expectedAction: result.validationOutcome.validationResult.expectedAction,
            resultSummary: summarizeReply(
              `Validation failed: ${result.validationOutcome.validationResult.summary}`,
              1200
            ),
          },
        },
      })
    : null;

  await apiPatch(`/runs/${run.id}/status`, {
    status: "running",
    workerPhase: "posting_validation",
  });
  await apiPost("/messages", {
    branchId: run.branchId,
    runId: run.id,
    role: "assistant",
    kind: "validation",
    contentText: result.validationOutcome.validationMessage || (
      result.validationOutcome.validationResult.verdict === "pass"
        ? "Validation passed."
        : "Validation failed."
    ),
  });

  return result;
}

module.exports = {
  executeWorkflowRun,
};
