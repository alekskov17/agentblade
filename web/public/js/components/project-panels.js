import { escapeHtml } from "../utils.js";
import { getProjectMcpServers } from "./mcp-panels.js";

function fillProfileForm(template, el) {
  const mapping = {
    "profile-name": template.name || "",
    "profile-description": template.description || "",
    "profile-user-role": template.userRole || "",
    "profile-language": template.language || "ru",
    "profile-about-user": template.aboutUser || "",
    "profile-tone": template.tone || "",
    "profile-response-format": template.responseFormat || "",
    "profile-coding-style": template.codingStyle || "",
    "profile-interaction-rules": template.interactionRules || "",
    "profile-hard-constraints": template.hardConstraints || "",
    "profile-forbidden-actions": template.forbiddenActions || "",
  };

  Object.entries(mapping).forEach(([id, value]) => {
    if (el(id)) {
      el(id).value = value;
    }
  });
}

export function renderProjectSlidePanel({
  ctx,
  state,
  project,
  titleNode,
  subtitleNode,
  bodyNode,
  footNode,
  openSlidePanel,
  closeSlidePanel,
  setBanner,
  el,
  getMemoryFormModel,
  profileTemplates,
  profileToForm,
}) {
  if (state.slidePanel.kind === "memory-settings") {
    const memory = project.projectMemory || {};
    const memoryForm = getMemoryFormModel(memory);
    titleNode.textContent = "Project Memory Settings";
    subtitleNode.textContent = project.name;
    bodyNode.innerHTML = `
      <div class="mini-card">
        <div class="item-title">Memory Control</div>
        <div class="hint" style="margin-top: 4px;">Пользователь редактирует память в удобном текстовом формате, а внутри проекта данные сохраняются структурно.</div>
      </div>
      <div class="panel-grid">
        <div class="form-grid">
          <div class="section-title">Project Brief</div>
          <textarea id="memory-project-brief" class="textarea" placeholder="Кратко опиши проект, цель и контекст для агента">${escapeHtml(memoryForm.projectBrief)}</textarea>
        </div>
        <div class="form-grid">
          <div class="section-title">Prompt Notes</div>
          <textarea id="memory-prompt-notes" class="textarea" placeholder="Что агент должен помнить постоянно: ограничения, архитектура, важные вводные">${escapeHtml(memoryForm.promptNotes)}</textarea>
        </div>
        <div class="form-grid">
          <div class="section-title">Invariants</div>
          <textarea id="memory-invariants" class="textarea" placeholder="Ненарушаемые правила. Одна строка = один инвариант, который ассистент не имеет права нарушать">${escapeHtml(memoryForm.invariants)}</textarea>
        </div>
        <div class="form-grid">
          <div class="section-title">Working Rules</div>
          <textarea id="memory-working-rules" class="textarea" placeholder="Правила работы агента по проекту">${escapeHtml(memoryForm.workingRules)}</textarea>
        </div>
        <div class="form-grid">
          <div class="section-title">Response Style</div>
          <textarea id="memory-response-style" class="textarea" placeholder="Предпочтительный стиль ответов, формат, подача">${escapeHtml(memoryForm.responseStyle)}</textarea>
        </div>
        <div class="form-grid">
          <div class="section-title">Key Decisions</div>
          <textarea id="memory-decisions-text" class="textarea" placeholder="Одна строка = одно важное решение проекта">${escapeHtml(memoryForm.decisionsText)}</textarea>
        </div>
        <div class="form-grid">
          <div class="section-title">Project Knowledge</div>
          <textarea id="memory-knowledge-text" class="textarea" placeholder="Одна строка = один важный факт или знание о проекте">${escapeHtml(memoryForm.knowledgeText)}</textarea>
        </div>
      </div>
    `;
    footNode.innerHTML = `
      <div class="hint">Version: ${memory.version || 0}</div>
      <div class="row">
        <button id="memory-cancel" class="btn secondary">Cancel</button>
        <button id="memory-save" class="btn">Save Memory</button>
      </div>
    `;
    el("memory-cancel").addEventListener("click", closeSlidePanel);
    el("memory-save").addEventListener("click", () => ctx.withUiError(ctx.actions.saveProjectMemory));
    return true;
  }

  if (state.slidePanel.kind === "project-settings") {
    const apiSettings = project.projectMemory?.preferencesJson?.apiSettings || {};
    const mcpServers = getProjectMcpServers(project);
    const profileOptions = [
      '<option value="">No profile</option>',
      ...state.userProfiles.map((profile) => `<option value="${escapeHtml(profile.id)}"${project.userProfile?.id === profile.id ? " selected" : ""}>${escapeHtml(profile.name)}</option>`),
    ].join("");
    titleNode.textContent = "Project Settings";
    subtitleNode.textContent = project.name;
    bodyNode.innerHTML = '<div class="mini-card">'
      + '<div class="item-title">Connection Settings</div>'
      + '<div class="panel-grid" style="margin-top: 8px;">'
      + '<div class="form-grid">'
      + '<div class="section-title">Model</div>'
      + '<select id="project-default-model" class="select">'
      + `<option value="gpt-4.1-mini"${project.defaultModel === "gpt-4.1-mini" ? " selected" : ""}>gpt-4.1-mini</option>`
      + `<option value="gpt-4.1"${project.defaultModel === "gpt-4.1" ? " selected" : ""}>gpt-4.1</option>`
      + `<option value="gpt-4o-mini"${project.defaultModel === "gpt-4o-mini" ? " selected" : ""}>gpt-4o-mini</option>`
      + `<option value="gpt-4o"${project.defaultModel === "gpt-4o" ? " selected" : ""}>gpt-4o</option>`
      + `<option value="o4-mini"${project.defaultModel === "o4-mini" ? " selected" : ""}>o4-mini</option>`
      + "</select>"
      + "</div>"
      + '<div class="form-grid">'
      + '<div class="section-title">API Provider</div>'
      + '<select id="project-api-provider" class="select">'
      + `<option value="openai"${(apiSettings.provider || "openai") === "openai" ? " selected" : ""}>OpenAI</option>`
      + `<option value="openrouter"${apiSettings.provider === "openrouter" ? " selected" : ""}>OpenRouter</option>`
      + `<option value="anthropic"${apiSettings.provider === "anthropic" ? " selected" : ""}>Anthropic</option>`
      + `<option value="custom"${apiSettings.provider === "custom" ? " selected" : ""}>Custom</option>`
      + "</select>"
      + "</div>"
      + '<div class="form-grid" style="grid-column: 1 / -1;">'
      + '<div class="section-title">API Key</div>'
      + `<input id="project-api-key" class="field" type="password" placeholder="sk-..." value="${escapeHtml(apiSettings.apiKey || "")}" />`
      + '<div class="hint">Ключ сохраняется во внутренних настройках проекта. На этом этапе он хранится без отдельного шифрования.</div>'
      + "</div>"
      + "</div>"
      + "</div>"
      + '<div class="mini-card">'
      + '<div class="item-title">MCP Servers</div>'
      + '<div class="kv-grid" style="margin-top: 8px;">'
      + `<div class="kv-row"><div class="kv-label">Connected</div><div class="kv-value">${mcpServers.length}</div></div>`
      + `<div class="kv-row"><div class="kv-label">Active</div><div class="kv-value">${mcpServers.filter((item) => item.enabled !== false).length}</div></div>`
      + `<div class="kv-row"><div class="kv-label">Write-enabled</div><div class="kv-value">${mcpServers.filter((item) => item.allowWriteTools).length}</div></div>`
      + "</div>"
      + '<div class="hint" style="margin-top: 8px;">Управление MCP серверами вынесено в отдельную панель: там можно добавлять, отключать, удалять и смотреть настройки каждого сервера.</div>'
      + '<div class="row" style="margin-top: 8px;">'
      + '<button id="project-open-mcp-manager" class="btn secondary">Open MCP Manager</button>'
      + "</div>"
      + "</div>"
      + '<div class="mini-card">'
      + '<div class="item-title">Personalization Profile</div>'
      + '<div class="panel-grid" style="margin-top: 8px;">'
      + '<div class="form-grid" style="grid-column: 1 / -1;">'
      + '<div class="section-title">Active Profile</div>'
      + `<select id="project-user-profile" class="select">${profileOptions}</select>`
      + '<div class="hint">Профиль задает язык, стиль ответа, формат и ограничения пользователя поверх памяти проекта.</div>'
      + "</div>"
      + "</div>"
      + '<div class="row" style="margin-top: 8px;">'
      + '<button id="project-profile-edit" class="btn secondary">Edit Profile</button>'
      + '<button id="project-profile-create" class="btn secondary">New Profile</button>'
      + "</div>"
      + "</div>"
      + '<div class="mini-card">'
      + '<div class="item-title">Project Overview</div>'
      + '<div class="kv-grid" style="margin-top: 8px;">'
      + `<div class="kv-row"><div class="kv-label">Name</div><div class="kv-value">${escapeHtml(project.name)}</div></div>`
      + `<div class="kv-row"><div class="kv-label">Slug</div><div class="kv-value">${escapeHtml(project.slug)}</div></div>`
      + `<div class="kv-row"><div class="kv-label">Policy</div><div class="kv-value">${escapeHtml(project.policyMode)}</div></div>`
      + `<div class="kv-row"><div class="kv-label">Context</div><div class="kv-value">${escapeHtml(project.defaultContextStrategy)}</div></div>`
      + "</div>"
      + "</div>";
    footNode.innerHTML = '<div class="hint">Project model, API, and MCP connection settings.</div><div class="row"><button id="project-settings-close" class="btn secondary">Close</button><button id="project-settings-save" class="btn">Save Settings</button></div>';
    el("project-settings-close").addEventListener("click", closeSlidePanel);
    el("project-settings-save").addEventListener("click", () => ctx.withUiError(ctx.actions.saveProjectSettings));
    el("project-open-mcp-manager").addEventListener("click", () => openSlidePanel("mcp-servers"));
    el("project-profile-edit").addEventListener("click", () => {
      const profileId = el("project-user-profile").value;
      if (!profileId) {
        setBanner("Select a profile first.", "error");
        return;
      }
      openSlidePanel("user-profile-settings", { profileId });
    });
    el("project-profile-create").addEventListener("click", () => openSlidePanel("user-profile-settings", { create: true }));
    return true;
  }

  if (state.slidePanel.kind === "user-profile-settings") {
    const payload = state.slidePanel.payload || {};
    const profile = payload.create
      ? null
      : state.userProfiles.find((item) => item.id === payload.profileId) || project.userProfile || null;
    const profileForm = profileToForm(profile);

    titleNode.textContent = profile ? "User Profile Settings" : "Create User Profile";
    subtitleNode.textContent = profile ? profile.name : project.name;
    bodyNode.innerHTML = '<div class="mini-card">'
      + '<div class="item-title">User Personalization</div>'
      + '<div class="hint" style="margin-top: 4px;">Профиль применяется к каждому запросу и задает стиль работы агента для конкретного пользователя.</div>'
      + "</div>"
      + '<div class="mini-card">'
      + '<div class="item-title">Templates</div>'
      + '<div class="row" style="margin-top: 8px;">'
      + '<button class="btn secondary" data-profile-template="developer">Developer</button>'
      + '<button class="btn secondary" data-profile-template="architect">Architect</button>'
      + '<button class="btn secondary" data-profile-template="manager">Manager</button>'
      + "</div>"
      + "</div>"
      + '<div class="panel-grid">'
      + '<div class="form-grid"><div class="section-title">Profile Name</div><input id="profile-name" class="field" placeholder="Main profile" value="' + escapeHtml(profileForm.name) + '" /></div>'
      + '<div class="form-grid"><div class="section-title">Description</div><input id="profile-description" class="field" placeholder="Краткое описание профиля" value="' + escapeHtml(profileForm.description) + '" /></div>'
      + '<div class="form-grid"><div class="section-title">User Role</div><input id="profile-user-role" class="field" placeholder="Например: founder, tech lead, designer" value="' + escapeHtml(profileForm.userRole) + '" /></div>'
      + '<div class="form-grid"><div class="section-title">Language</div><input id="profile-language" class="field" placeholder="ru, en" value="' + escapeHtml(profileForm.language) + '" /></div>'
      + '<div class="form-grid" style="grid-column: 1 / -1;"><div class="section-title">About User</div><textarea id="profile-about-user" class="textarea" placeholder="Что агенту важно знать о пользователе">' + escapeHtml(profileForm.aboutUser) + "</textarea></div>"
      + '<div class="form-grid"><div class="section-title">Tone</div><textarea id="profile-tone" class="textarea" placeholder="Какой тон общения предпочитает пользователь">' + escapeHtml(profileForm.tone) + "</textarea></div>"
      + '<div class="form-grid"><div class="section-title">Response Format</div><textarea id="profile-response-format" class="textarea" placeholder="Например: кратко, списком, с шагами, с примерами кода">' + escapeHtml(profileForm.responseFormat) + "</textarea></div>"
      + '<div class="form-grid"><div class="section-title">Coding Style</div><textarea id="profile-coding-style" class="textarea" placeholder="Предпочтения по коду, архитектуре, комментариям">' + escapeHtml(profileForm.codingStyle) + "</textarea></div>"
      + '<div class="form-grid"><div class="section-title">Interaction Rules</div><textarea id="profile-interaction-rules" class="textarea" placeholder="Как агент должен вести диалог и принимать решения">' + escapeHtml(profileForm.interactionRules) + "</textarea></div>"
      + '<div class="form-grid"><div class="section-title">Hard Constraints</div><textarea id="profile-hard-constraints" class="textarea" placeholder="Жесткие ограничения: что обязательно учитывать">' + escapeHtml(profileForm.hardConstraints) + "</textarea></div>"
      + '<div class="form-grid"><div class="section-title">Forbidden Actions</div><textarea id="profile-forbidden-actions" class="textarea" placeholder="Что агент не должен делать без согласования">' + escapeHtml(profileForm.forbiddenActions) + "</textarea></div>"
      + "</div>";
    footNode.innerHTML = '<div class="hint">Профиль пользователя применяется поверх project memory.</div><div class="row"><button id="profile-close" class="btn secondary">Close</button><button id="profile-save" class="btn">Save Profile</button></div>';
    el("profile-close").addEventListener("click", closeSlidePanel);
    el("profile-save").addEventListener("click", () => ctx.withUiError(ctx.actions.saveUserProfile));
    bodyNode.querySelectorAll("[data-profile-template]").forEach((node) => {
      node.addEventListener("click", () => {
        const template = profileTemplates[node.dataset.profileTemplate];
        if (template) {
          fillProfileForm(template, el);
        }
      });
    });
    return true;
  }

  return false;
}
