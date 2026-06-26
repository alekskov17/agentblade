function findWorkflowNodeByType(executionPlan, type, stage = "") {
  const nodes = executionPlan?.workflowGraph?.nodes;
  if (!Array.isArray(nodes)) {
    return null;
  }

  return nodes.find((item) =>
    String(item?.type || "").trim() === String(type || "").trim()
    && (!stage || String(item?.stage || "").trim() === String(stage).trim())
  ) || null;
}

async function executeDoneFinishPath({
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
}) {
  if (!workflowRuntime?.isEnabled() || finalTaskStage !== "done" || validationOutcome) {
    return {
      finishNode: null,
    };
  }

  const finishNode = workflowRuntime.getNodeForStage("done")
    || executionPlan.workflowGraph?.nodes?.find((item) => String(item.type || "").trim() === "finish")
    || null;

  if (!finishNode) {
    return {
      finishNode: null,
    };
  }

  const doneTaskPatch = {
    stage: "done",
    status: "done",
    currentStep: validationOutcome?.validationResult?.currentStep || "Task completed.",
    expectedAction: validationOutcome?.validationResult?.expectedAction || "none",
    resultSummary: summarizeReply(reply, 1200),
  };
  const doneTaskStateNode = findWorkflowNodeByType(executionPlan, "set_task_state", "done")
    || findWorkflowNodeByType(executionPlan, "set_task_state");

  if (doneTaskStateNode && run.taskId) {
    await workflowRuntime.runPlannedPath([{
      node: doneTaskStateNode,
      payload: {
        inputJson: {
          targetStage: "done",
          taskId: run.taskId,
        },
        outputJson: {
          result: "task_updated_for_done",
        },
        fromNodeKey: validationNeeded
          ? (validationRouteOutcome?.validationNodeKey || null)
          : (workflowPromptNodeKey || executionPlan.startNodeKey),
        nextNodeKey: finishNode.key,
        taskPatch: doneTaskPatch,
        stateJson: {
          taskStage: "done",
        },
      },
    }]);
  }

  await workflowRuntime.runPlannedPath([{
    node: finishNode,
    payload: {
      inputJson: {
        finalTaskStage,
        runStatus: "completed",
      },
      outputJson: {
        finalTaskStage,
        resultSummary: summarizeReply(reply, 800),
      },
      fromNodeKey: validationNeeded
        ? (validationRouteOutcome?.validationNodeKey || null)
        : (workflowPromptNodeKey || executionPlan.startNodeKey),
      nextNodeKey: finishNode.key,
      stateJson: {
        finalTaskStage,
      },
    },
  }]);

  return {
    finishNode,
  };
}

module.exports = {
  executeDoneFinishPath,
  findWorkflowNodeByType,
};
