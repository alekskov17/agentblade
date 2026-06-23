import { escapeHtml } from "../utils.js";

export function renderRunCard(run, options) {
  const {
    runStatusClass,
    workerPhaseLabel,
  } = options;

  return `
    <div class="run run-card" data-run-id="${run.id}">
      <div class="run-title">Run ${escapeHtml(run.id.slice(0, 8))}</div>
      <div class="status-label" style="margin-bottom: 8px;">
        <span class="status-chip ${runStatusClass(run.status)}"></span>
        <span>${escapeHtml(run.status)}</span>
      </div>
      <div class="run-meta">phase: ${escapeHtml(workerPhaseLabel(run))}</div>
      <div class="run-meta">mode: ${escapeHtml(run.runMode)}</div>
      <div class="run-meta">model: ${escapeHtml(run.model)}</div>
      <div class="run-meta">created: ${escapeHtml(run.createdAt)}</div>
    </div>
  `;
}
