import { escapeHtml } from "../utils.js";

export function renderTopbarTabs(projects, selectedProjectId) {
  const tabs = projects.map((project) => `
    <button class="tab ${project.id === selectedProjectId ? "active" : ""}" data-project-id="${project.id}" role="tab" aria-selected="${project.id === selectedProjectId ? "true" : "false"}">
      <div class="tab-title">${escapeHtml(project.name)}</div>
    </button>
  `).join("");

  return tabs + `
    <button id="show-project-create" class="tab tab-add" title="Add project" aria-label="Add project">+</button>
  `;
}
