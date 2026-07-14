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
    project,
    taskState: null,
    reply: null,
    validationNeeded: false,
    messages,
  });
  const workflowPromptNodeKey = preludeRouteOutcome.promptNodeKey || "";

  // wait_condition node: prelude stopped to wait for a poll condition.
  // Don't call the model — the run stays "running" (workerPhase: waiting_condition)
  // until tickPollChecks re-enqueues it.
  if (preludeRouteOutcome.waiting) {
    return { paused: true };
  }

  const preludeAgentLoopFailed = preludeRouteOutcome?.context?.agentLoopFailed === true;
  if (preludeAgentLoopFailed) {
    const failureSummary = String(preludeRouteOutcome?.context?.agentLoopResult || "").trim();

    await apiPost("/messages", {
      branchId: run.branchId,
      runId: run.id,
      role: "assistant",
      kind: "workflow_blocked",
      contentText: [
        "Workflow остановлен.",
        failureSummary || "Агент не смог завершить шаг автоматически.",
        "",
        "Проверьте сообщение, скорректируйте запрос или workflow и запустите продолжение.",
      ].join("\n").trim(),
    }).catch(() => {});

    await apiPatch(`/runs/${run.id}/status`, {
      status: "paused",
      workerPhase: "paused",
      errorText: failureSummary || "Workflow prelude failed before assistant reply generation.",
    });

    return {
      paused: true,
      suppressedChatReply: true,
      suppressionReason: "prelude_agent_loop_failed",
    };
  }

  if (preludeRouteOutcome?.context?.workflowBlocked === true) {
    const portainerState = preludeRouteOutcome.context.portainerDeployState || {};
    const issues = Array.isArray(portainerState.issues)
      ? Array.from(new Set(portainerState.issues.map((item) => String(item || "").trim()).filter(Boolean)))
      : [];
    const missingVariables = issues
      .map((issue) => {
        const match = issue.match(/Template variable "([^"]+)"/);
        return match ? match[1] : "";
      })
      .filter(Boolean);
    const uniqueMissingVariables = Array.from(new Set(missingVariables));
    const blockedReason = String(preludeRouteOutcome.context.workflowBlockedReason || "Workflow blocked.").trim();
    const contentText = [
      "Workflow остановлен на deterministic preflight.",
      blockedReason,
      "",
      portainerState.templateId ? `Шаблон найден: templateId=${portainerState.templateId}` : "",
      portainerState.stackName ? `Целевой stackName: ${portainerState.stackName}` : "",
      portainerState.mode ? `Режим окружения: ${portainerState.mode}` : "",
      "",
      uniqueMissingVariables.length
        ? "Не хватает значений переменных шаблона:"
        : "Проблемы preflight:",
      ...(uniqueMissingVariables.length
        ? uniqueMissingVariables.map((name) => `- ${name}`)
        : issues.slice(0, 20).map((issue) => `- ${issue}`)),
      "",
      "Передайте значения этих переменных, после этого workflow сможет продолжить деплой.",
    ].filter(Boolean).join("\n");

    await apiPost("/messages", {
      branchId: run.branchId,
      runId: run.id,
      role: "assistant",
      kind: "workflow_blocked",
      contentText,
    }).catch(() => {});

    await apiPatch(`/runs/${run.id}/status`, {
      status: "paused",
      workerPhase: "paused",
      errorText: blockedReason,
    }).catch(() => {});

    return {
      paused: true,
      suppressedChatReply: true,
      suppressionReason: "workflow_blocked",
    };
  }

  if (preludeRouteOutcome?.context?.portainerVerifyOk === true) {
    const preflight = preludeRouteOutcome.context.portainerDeployState || {};
    const deployResult = preludeRouteOutcome.context.portainerDeployResult || {};
    const verification = preludeRouteOutcome.context.portainerDeployVerification || {};
    const services = Array.isArray(verification.services) ? verification.services : [];
    const stackName = verification.stackName || deployResult.stackName || preflight.stackName || "";
    const contentText = [
      "Portainer deployment completed.",
      "",
      stackName ? `Stack: ${stackName}` : "",
      preflight.templateTitle ? `Template: ${preflight.templateTitle}` : "",
      preflight.environmentId ? `Environment ID: ${preflight.environmentId}` : "",
      preflight.mode ? `Mode: ${preflight.mode}` : "",
      `Services found: ${Number(verification.serviceCount || services.length || 0)}`,
      ...(services.length
        ? ["", "Services:", ...services.map((service) => `- ${service.name || service.id || "unknown"}`)]
        : []),
    ].filter(Boolean).join("\n");

    await apiPost("/messages", {
      branchId: run.branchId,
      runId: run.id,
      role: "assistant",
      kind: "workflow_done",
      contentText,
    }).catch(() => {});

    if (run.taskId) {
      await apiPatch(`/tasks/${run.taskId}`, {
        stage: "done",
        status: "done",
        currentStep: `Portainer deployment verified for stack "${stackName || "unknown"}".`,
        expectedAction: "",
        resultSummary: summarizeReply(contentText, 1200),
      }).catch(() => {});
    }

    if (workflowRuntime?.state?.execution?.id) {
      await workflowRuntime.finish({
        finalTaskStage: "done",
        validationVerdict: "pass",
        resultSummary: summarizeReply(contentText, 1200),
      }, {
        status: "completed",
        currentNodeKey: "finish",
        stateJson: {
          finalTaskStage: "done",
        },
        waitingReason: "",
      }).catch(() => {});
    }

    await apiPatch(`/runs/${run.id}/status`, {
      status: "completed",
      workerPhase: "completed",
      errorText: "",
    }).catch(() => {});

    return {
      paused: true,
      suppressedChatReply: true,
      suppressionReason: "portainer_deploy_verified",
    };
  }

  const replyPayload = await generateAssistantReply(run, messages, project, {
    preludeRouteOutcome,
  });
  const rawReply = replyPayload.rawReply;
  const parsedTaskState = parseTaskStateBlock(rawReply);
  const parsedTaskStepUpdate = parseTaskStepUpdateBlock(rawReply);
  const rawTaskStateBlock = extractTaggedBlock(rawReply, "TASK_STATE");
  const rawTaskStepUpdateBlock = extractTaggedBlock(rawReply, "TASK_STEP_UPDATE");
  let reply = String(stripTaskStateBlock(rawReply) || '').trim();
  if (!reply) {
    const latestUserText = [...messages]
      .reverse()
      .find((message) => message?.role === 'user')?.contentText || '';
    reply = /^(?:привет|здравствуй(?:те)?|добрый\s+(?:день|вечер|утро)|hello|hi)[!.?\s]*$/i.test(String(latestUserText).trim())
      ? 'Здравствуйте! Чем могу помочь?'
      : 'Модель завершила обработку, но не вернула текстовый ответ. Уточните запрос или повторите его ещё раз.';
  }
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
    tokenCountEstimate: Number(replyPayload.modelMetrics?.totalTokens || 0) || undefined,
    metadataJson: replyPayload.modelMetrics && Object.keys(replyPayload.modelMetrics).length
      ? { modelMetrics: replyPayload.modelMetrics }
      : {},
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
