async function prepareTaskForValidation({
  run,
  reply,
  context,
}) {
  const {
    apiGet,
    apiPatch,
    summarizeReply,
  } = context;

  if (!run.taskId) {
    return {
      latestTaskBeforeValidation: null,
      planningStepBeforeValidation: null,
      executionStepBeforeValidation: null,
    };
  }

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

  return {
    latestTaskBeforeValidation,
    planningStepBeforeValidation,
    executionStepBeforeValidation,
  };
}

async function finalizeRunLifecycle({
  runId,
  run,
  workflowRuntime,
  finishNode,
  workflowTailOutcome,
  finalTaskStage,
  validationOutcome,
  reply,
  context,
}) {
  const {
    apiPatch,
    summarizeReply,
  } = context;

  if (workflowRuntime.state.execution?.id) {
    await workflowRuntime.finish({
      finalTaskStage,
      validationVerdict: validationOutcome?.validationResult?.verdict || null,
      resultSummary: summarizeReply(reply, 1200),
    }, {
      status: "completed",
      currentNodeKey: finishNode?.key || workflowTailOutcome?.finishedNodeKey || undefined,
      stateJson: {
        finalTaskStage,
      },
      waitingReason: "",
    });
  }

  await apiPatch(`/runs/${runId}/status`, {
    status: "completed",
    workerPhase: "completed",
  });

  return {
    runId: run.id,
    finalTaskStage,
  };
}

module.exports = {
  finalizeRunLifecycle,
  prepareTaskForValidation,
};
