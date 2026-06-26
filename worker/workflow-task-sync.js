async function syncTaskAfterRun({
  run,
  runId,
  reply,
  taskState,
  validationOutcome,
  workflowTailOutcome,
  parsedTaskStepUpdate,
  context,
}) {
  const {
    apiGet,
    apiPatch,
    applyTaskStepUpdate,
    deriveTaskStateHeuristics,
    summarizeReply,
  } = context;

  if (!run.taskId) {
    return {
      finalTaskStage: validationOutcome
        ? (workflowTailOutcome?.appliedStage
          || (validationOutcome.validationResult.verdict === "pass"
            ? "done"
            : validationOutcome.validationResult.nextStage))
        : taskState.stage,
    };
  }

  await apiPatch(`/runs/${runId}/status`, {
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

    if (!workflowTailOutcome?.appliedStage) {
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
    }
  } else {
    try {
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
    } catch (err) {
      console.warn("[syncTaskAfterRun] task patch failed (non-fatal):", err.message);
    }
  }

  return {
    finalTaskStage: validationOutcome
      ? (workflowTailOutcome?.appliedStage
        || (validationOutcome.validationResult.verdict === "pass"
          ? "done"
          : validationOutcome.validationResult.nextStage))
      : taskState.stage,
  };
}

module.exports = {
  syncTaskAfterRun,
};
