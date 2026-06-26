import { escapeHtml } from "../utils.js";

export function renderTaskDetailPanel({
  run,
  titleNode,
  subtitleNode,
  bodyNode,
  footNode,
  el,
  closeSlidePanel,
  taskStateBadges,
  workerPhaseLabel,
}) {
  const task = run.task || null;

  titleNode.textContent = "Task Detail";
  subtitleNode.textContent = `Run ${run.id.slice(0, 8)}`;
  bodyNode.innerHTML = '<div class="panel-grid">'
    + '<div class="mini-card"><div class="item-title">Run State</div><div class="kv-grid" style="margin-top: 8px;">'
    + `<div class="kv-row"><div class="kv-label">Status</div><div class="kv-value">${escapeHtml(run.status)}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Worker Phase</div><div class="kv-value">${escapeHtml(workerPhaseLabel(run))}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Mode</div><div class="kv-value">${escapeHtml(run.runMode)}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Model</div><div class="kv-value">${escapeHtml(run.model)}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Created</div><div class="kv-value">${escapeHtml(run.createdAt)}</div></div>`
    + "</div></div>"
    + '<div class="mini-card"><div class="item-title">Execution</div><div class="kv-grid" style="margin-top: 8px;">'
    + `<div class="kv-row"><div class="kv-label">Started</div><div class="kv-value">${escapeHtml(run.startedAt || "n/a")}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Completed</div><div class="kv-value">${escapeHtml(run.completedAt || "n/a")}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Branch</div><div class="kv-value">${escapeHtml(run.branchId || "n/a")}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Chat</div><div class="kv-value">${escapeHtml(run.chatId || "n/a")}</div></div>`
    + "</div></div></div>"
    + (task
      ? '<div class="mini-card"><div class="row space-between gap-sm"><div class="item-title">Task State Machine</div>' + taskStateBadges(task) + '</div><div class="kv-grid" style="margin-top: 8px;">'
        + `<div class="kv-row"><div class="kv-label">Task</div><div class="kv-value">${escapeHtml(task.title || "n/a")}</div></div>`
        + `<div class="kv-row"><div class="kv-label">Stage</div><div class="kv-value">${escapeHtml(task.stage || "n/a")}</div></div>`
        + `<div class="kv-row"><div class="kv-label">Current step</div><div class="kv-value">${escapeHtml(task.currentStep || "n/a")}</div></div>`
        + `<div class="kv-row"><div class="kv-label">Expected</div><div class="kv-value">${escapeHtml(task.expectedAction || "n/a")}</div></div>`
        + "</div></div>"
      : "")
    + '<div class="mini-card"><div class="item-title">Task Audit Trail</div><div class="kv-grid" style="margin-top: 8px;">'
    + `<div class="kv-row"><div class="kv-label">Source</div><div class="kv-value">${escapeHtml(run.taskAuditSource || "n/a")}</div></div>`
    + '</div><div class="section-title" style="margin-top: 10px;">TASK_STATE</div>'
    + `<div class="preview-box">${escapeHtml(run.taskStateAuditText || "No TASK_STATE block saved.")}</div>`
    + '<div class="section-title" style="margin-top: 10px;">TASK_STEP_UPDATE</div>'
    + `<div class="preview-box">${escapeHtml(run.taskStepAuditText || "No TASK_STEP_UPDATE block saved.")}</div></div>`
    + '<div class="mini-card"><div class="item-title">Error / Notes</div><div class="hint" style="margin-top: 8px;">'
    + `${escapeHtml(run.errorText || "No error recorded.")}</div></div>`;
  footNode.innerHTML = '<div class="hint">Detailed run view powered by the universal slide panel.</div><div class="row"><button id="task-detail-close" class="btn secondary">Close</button></div>';
  el("task-detail-close").addEventListener("click", closeSlidePanel);
}

export function renderTaskStateDetailPanel({
  task,
  latestTaskRun,
  titleNode,
  subtitleNode,
  bodyNode,
  footNode,
  el,
  closeSlidePanel,
  renderTaskStepsMarkup,
  taskStateBadges,
  taskNeedsPlanConfirmation,
  canSendTaskBackToExecution,
  canMarkTaskBlocked,
  canMarkTaskDone,
  ctx,
}) {
  titleNode.textContent = "Task State Machine";
  subtitleNode.textContent = task.title || "Task";
  bodyNode.innerHTML = '<div class="panel-grid">'
    + '<div class="mini-card"><div class="row space-between gap-sm"><div class="item-title">Task Overview</div>' + taskStateBadges(task) + '</div><div class="kv-grid" style="margin-top: 8px;">'
    + `<div class="kv-row"><div class="kv-label">Stage</div><div class="kv-value">${escapeHtml(task.stage || "n/a")}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Status</div><div class="kv-value">${escapeHtml(task.status || "n/a")}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Pause Requested</div><div class="kv-value">${task.pauseRequested ? "yes" : "no"}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Current step</div><div class="kv-value">${escapeHtml(task.currentStep || "n/a")}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Expected</div><div class="kv-value">${escapeHtml(task.expectedAction || "n/a")}</div></div>`
    + "</div></div>"
    + `<div class="mini-card"><div class="item-title">Goal</div><div class="hint" style="margin-top: 8px;">${escapeHtml(task.goal || "No goal provided.")}</div></div>`
    + (task.resultSummary ? `<div class="mini-card"><div class="item-title">Result Summary</div><div class="preview-box">${escapeHtml(task.resultSummary)}</div></div>` : "")
    + (latestTaskRun
      ? '<div class="mini-card"><div class="item-title">Latest Run Audit</div><div class="kv-grid" style="margin-top: 8px;">'
        + `<div class="kv-row"><div class="kv-label">Run</div><div class="kv-value">${escapeHtml(latestTaskRun.id.slice(0, 8))}</div></div>`
        + `<div class="kv-row"><div class="kv-label">Source</div><div class="kv-value">${escapeHtml(latestTaskRun.taskAuditSource || "n/a")}</div></div>`
        + '</div><div class="section-title" style="margin-top: 10px;">TASK_STATE</div>'
        + `<div class="preview-box">${escapeHtml(latestTaskRun.taskStateAuditText || "No TASK_STATE block saved.")}</div>`
        + '<div class="section-title" style="margin-top: 10px;">TASK_STEP_UPDATE</div>'
        + `<div class="preview-box">${escapeHtml(latestTaskRun.taskStepAuditText || "No TASK_STEP_UPDATE block saved.")}</div></div>`
      : "")
    + '</div>';
  footNode.innerHTML = '<div class="hint">Manage the task state machine directly from this panel.</div><div class="row"><button id="task-state-close" class="btn secondary">Close</button>'
    + (taskNeedsPlanConfirmation(task) ? '<button id="task-state-confirm" class="btn">Confirm Plan</button>' : "")
    + (canSendTaskBackToExecution(task) ? '<button id="task-state-execution" class="btn secondary">Back To Execution</button>' : "")
    + (canMarkTaskBlocked(task) ? '<button id="task-state-blocked" class="btn secondary">Blocked</button>' : "")
    + `<button id="task-state-pause" class="btn secondary">${task.status === "paused" ? "Pause Requested" : "Pause"}</button><button id="task-state-resume" class="btn secondary">Resume</button>`
    + (canMarkTaskDone(task) ? '<button id="task-state-done" class="btn">Done</button>' : "")
    + "</div>";
  el("task-state-close").addEventListener("click", closeSlidePanel);
  if (taskNeedsPlanConfirmation(task)) {
    el("task-state-confirm").addEventListener("click", () => ctx.withUiError(() => ctx.actions.confirmTaskPlan(task.id)));
  }
  if (canSendTaskBackToExecution(task)) {
    el("task-state-execution").addEventListener("click", () => ctx.withUiError(() => ctx.actions.updateTaskStage(task.id, "execution")));
  }
  if (canMarkTaskBlocked(task)) {
    el("task-state-blocked").addEventListener("click", () => ctx.withUiError(() => ctx.actions.updateTaskStage(task.id, "blocked")));
  }
  el("task-state-pause").addEventListener("click", () => ctx.withUiError(() => ctx.actions.pauseTask(task.id)));
  el("task-state-resume").addEventListener("click", () => ctx.withUiError(() => ctx.actions.resumeTask(task.id)));
  if (canMarkTaskDone(task)) {
    el("task-state-done").addEventListener("click", () => ctx.withUiError(() => ctx.actions.updateTaskStage(task.id, "done")));
  }
}

export function renderMessageDetailPanel({
  message,
  titleNode,
  subtitleNode,
  bodyNode,
  footNode,
  el,
  closeSlidePanel,
}) {
  titleNode.textContent = "Message Detail";
  subtitleNode.textContent = `Message ${message.seqNo}`;
  bodyNode.innerHTML = '<div class="mini-card"><div class="kv-grid">'
    + `<div class="kv-row"><div class="kv-label">Role</div><div class="kv-value">${escapeHtml(message.role)}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Seq</div><div class="kv-value">${escapeHtml(message.seqNo)}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Run</div><div class="kv-value">${escapeHtml(message.runId || "manual")}</div></div>`
    + `<div class="kv-row"><div class="kv-label">Kind</div><div class="kv-value">${escapeHtml(message.kind || "message")}</div></div>`
    + `</div></div><div class="preview-box">${escapeHtml(message.contentText || "")}</div>`;
  footNode.innerHTML = '<div class="hint">Message detail in slide panel.</div><div class="row"><button id="message-detail-close" class="btn secondary">Close</button></div>';
  el("message-detail-close").addEventListener("click", closeSlidePanel);
}
