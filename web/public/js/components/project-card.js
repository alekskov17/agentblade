import { escapeHtml } from "../utils.js";

export function renderProjectDetailCard(project) {
  if (!project) {
    return '<div class="subtle">Выбери проект или создай новый через вкладку +.</div>';
  }

  return `
    <div class="project-title-row">
      <div class="item-title">${escapeHtml(project.name)}</div>
      <button id="open-project-settings" class="icon-btn" title="Open project settings" aria-label="Open project settings">⚙</button>
    </div>
  `;
}
