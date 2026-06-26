import { escapeHtml } from "../utils.js";

export function renderTaskStepsMarkup(task) {
  const steps = task?.steps || [];
  if (!steps.length) {
    return '<div class="empty">No task steps yet.</div>';
  }

  return steps.map((step) => `
    <div class="run task-step-card">
      <div class="run-title">Step ${step.seqNo}: ${escapeHtml(step.title)}</div>
      <div class="run-meta">stage: ${escapeHtml(step.stage)} | status: ${escapeHtml(step.status)}</div>
      <div class="run-meta">expected: ${escapeHtml(step.expectedAction || "n/a")}</div>
      ${step.outputText ? '<div class="hint" style="margin-top: 6px;">' + escapeHtml(step.outputText) + '</div>' : ''}
    </div>
  `).join("");
}

export function renderTaskCard(task, options) {
  const {
    taskBadges = "",
    needsPlanConfirmation = false,
    canMarkDone = false,
    canMarkBlocked = false,
    canReturnToExecution = false,
    stepsMarkup = "",
  } = options;

  return `
    <div class="mini-card task-card">
      <div class="row space-between gap-sm"><div class="item-title">${escapeHtml(task.title)}</div>${taskBadges}</div>
      <div class="item-meta">stage: ${escapeHtml(task.stage)} | status: ${escapeHtml(task.status)}</div>
      <div class="hint" style="margin-top: 8px;">step: ${escapeHtml(task.currentStep || "n/a")}</div>
      <div class="hint" style="margin-top: 4px;">expected: ${escapeHtml(task.expectedAction || "n/a")}</div>
      <div class="row" style="margin-top: 8px;">
        <button class="btn small secondary" data-current-task-open="${task.id}">Open Task</button>
        ${needsPlanConfirmation ? '<button class="btn small" data-task-confirm="' + task.id + '">Confirm Plan</button>' : ''}
        <button class="btn small secondary" data-task-pause="${task.id}">Pause</button>
        <button class="btn small secondary" data-task-resume="${task.id}">Resume</button>
        ${canMarkDone ? '<button class="btn small secondary" data-task-status="done">Done</button>' : ''}
        ${canMarkBlocked ? '<button class="btn small secondary" data-task-status="blocked">Blocked</button>' : ''}
        ${canReturnToExecution ? '<button class="btn small secondary" data-task-status="execution">Back To Execution</button>' : ''}
      </div>
    </div>
    ${stepsMarkup}
  `;
}
