import { escapeHtml } from "./utils.js";
import { renderTopbarTabs } from "./components/topbar.js";
import { renderProjectDetailCard } from "./components/project-card.js";
import { renderTaskCard, renderTaskStepsMarkup } from "./components/task-card.js";
import { renderRunCard } from "./components/run-card.js";
import { renderMessageCard } from "./components/message-card.js";
import { clearSlidePanelLayout } from "./components/slide-panel.js";
import {
  canMarkTaskBlocked,
  canMarkTaskDone,
  canSendTaskBackToExecution,
  currentBranchTask,
  getMemoryFormModel,
  profileTemplates,
  profileToForm,
  progressByRun,
  runStatusClass,
  taskNeedsPlanConfirmation,
  taskStageProgress,
  taskStateBadges,
  workerPhaseLabel,
} from "./state.js";

export function createRenderer(ctx) {
  const { state, el } = ctx;
  const modalState = {
    onSubmit: null,
  };

  function getProjectMcpServers(project) {
    const servers = project?.projectMemory?.preferencesJson?.mcpServers;
    return Array.isArray(servers) ? servers : [];
  }

  function getMcpServerForm(server = null) {
    return {
      name: String(server?.name || ""),
      transport: String(server?.transport || "stdio") || "stdio",
      enabled: server?.enabled !== false,
      allowWriteTools: Boolean(server?.allowWriteTools),
      timeoutMs: server?.timeoutMs == null ? "" : String(server.timeoutMs),
      command: String(server?.command || ""),
      args: JSON.stringify(Array.isArray(server?.args) ? server.args : [], null, 2),
      cwd: String(server?.cwd || ""),
      url: String(server?.url || ""),
      headers: JSON.stringify(server?.headers && typeof server.headers === "object" && !Array.isArray(server.headers) ? server.headers : {}, null, 2),
      env: JSON.stringify(server?.env && typeof server.env === "object" && !Array.isArray(server.env) ? server.env : {}, null, 2),
    };
  }

  function renderMcpServerSummary(server) {
    const badges = [
      `<span class="mcp-badge ${server.enabled === false ? "disabled" : "enabled"}">${server.enabled === false ? "disabled" : "active"}</span>`,
      `<span class="mcp-badge">${escapeHtml(server.transport || "stdio")}</span>`,
    ];

    if (server.allowWriteTools) {
      badges.push('<span class="mcp-badge write">write tools</span>');
    }

    return badges.join("");
  }

  function renderMcpToolSummary(tool) {
    const badges = [];
    const annotations = tool?.annotations || {};

    badges.push(`<span class="mcp-badge">${escapeHtml(tool.name || "tool")}</span>`);
    badges.push(`<span class="mcp-badge ${annotations.readOnlyHint === false ? "write" : "enabled"}">${annotations.readOnlyHint === false ? "write" : "read-only"}</span>`);

    if (annotations.destructiveHint) {
      badges.push('<span class="mcp-badge disabled">destructive</span>');
    }

    return badges.join("");
  }

  function setBanner(message = "", type = "error") {
    const node = el("banner");
    if (!message) {
      node.className = "banner";
      node.textContent = "";
      return;
    }

    node.className = `banner ${type}`;
    node.textContent = message;
  }

  function setComposerState(mode, text = "") {
    state.composerState.mode = mode;
    state.composerState.text = text;
    renderComposerStatus();
  }

  async function runUiTask(task) {
    try {
      setBanner("");
      await task();
      return true;
    } catch (error) {
      setComposerState("idle");
      setBanner(error.message || "Unknown UI error");
      return false;
    }
  }

  function fillProfileForm(template) {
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

  function renderComposerStatus() {
    const node = el("composer-status");
    const currentTask = currentBranchTask(state);
    const currentRun = state.runs[0] || null;

    if (state.composerState.mode !== "idle") {
      node.innerHTML = `<span class="dot ${state.composerState.mode === "running" ? "running" : ""}"></span><span>${escapeHtml(state.composerState.text)}</span>`;
      return;
    }

    if (currentTask && (currentTask.stage === "paused" || currentTask.status === "paused")) {
      node.innerHTML = '<span class="dot paused"></span><span>Задача на паузе. Возобнови её, чтобы продолжить выполнение.</span>';
      return;
    }

    if (taskNeedsPlanConfirmation(currentTask)) {
      node.innerHTML = '<span class="dot"></span><span>План готов. Подтверди его, чтобы агент перешёл к выполнению.</span>';
      return;
    }

    if (currentRun && (currentRun.status === "queued" || currentRun.status === "running")) {
      const text = currentRun.status === "queued"
        ? "Сообщение отправлено. Задача стоит в очереди."
        : `Агент: ${workerPhaseLabel(currentRun)}.`;
      node.innerHTML = `<span class="dot running"></span><span>${escapeHtml(text)}</span>`;
      return;
    }

    node.innerHTML = "<span>Сообщение будет сразу отправлено агенту и запустит run.</span>";
  }

  function closeSlidePanel() {
    state.slidePanel.open = false;
    state.slidePanel.kind = null;
    state.slidePanel.payload = null;
    clearSlidePanelLayout({
      panel: el("slide-panel"),
      overlay: el("slide-panel-overlay"),
      body: el("slide-panel-body"),
      foot: el("slide-panel-foot"),
    });
  }

  function closeModal() {
    modalState.onSubmit = null;
    el("modal").classList.remove("open");
    el("modal").setAttribute("aria-hidden", "true");
    el("modal-overlay").classList.remove("open");
    el("modal-title").textContent = "Dialog";
    el("modal-subtitle").textContent = "";
    el("modal-body").innerHTML = "";
    el("modal-foot").innerHTML = "";
  }

  async function submitModal(getPayload) {
    if (!modalState.onSubmit) {
      closeModal();
      return;
    }

    const ok = await runUiTask(() => modalState.onSubmit(getPayload()));
    if (ok) {
      closeModal();
    }
  }

  function openModal({ title, subtitle = "", bodyHtml, footHtml, onSubmit = null }) {
    modalState.onSubmit = onSubmit;
    el("modal-title").textContent = title;
    el("modal-subtitle").textContent = subtitle;
    el("modal-body").innerHTML = bodyHtml;
    el("modal-foot").innerHTML = footHtml;
    el("modal").classList.add("open");
    el("modal").setAttribute("aria-hidden", "false");
    el("modal-overlay").classList.add("open");
  }

  function openProjectModal(onSubmit) {
    openModal({
      title: "New Project",
      subtitle: "Создание проекта без browser prompt.",
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Project Details</div>
          <div class="panel-grid" style="margin-top: 12px;">
            <div class="form-grid">
              <div class="section-title">Name</div>
              <input id="modal-project-name" class="field" placeholder="Project name" />
            </div>
            <div class="form-grid">
              <div class="section-title">Slug</div>
              <input id="modal-project-slug" class="field" placeholder="project-slug" />
            </div>
            <div class="form-grid" style="grid-column: 1 / -1;">
              <div class="section-title">Description</div>
              <textarea id="modal-project-description" class="textarea" placeholder="Краткое описание проекта"></textarea>
            </div>
          </div>
        </div>
      `,
      footHtml: `
        <div class="hint">Slug можно отредактировать вручную перед созданием.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">Create Project</button>
        </div>
      `,
      onSubmit,
    });

    const nameField = el("modal-project-name");
    const slugField = el("modal-project-slug");
    nameField.addEventListener("input", () => {
      if (!slugField.dataset.edited) {
        slugField.value = nameField.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      }
    });
    slugField.addEventListener("input", () => {
      slugField.dataset.edited = "true";
    });
    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({
      name: nameField.value.trim(),
      slug: slugField.value.trim(),
      description: el("modal-project-description").value.trim(),
    })));
  }

  function openBranchRenameModal(branch, onSubmit) {
    openModal({
      title: "Rename Branch",
      subtitle: branch.title || "Branch",
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Branch Title</div>
          <div class="form-grid" style="margin-top: 12px;">
            <input id="modal-branch-title" class="field" placeholder="Branch title" value="${escapeHtml(branch.title || "")}" />
          </div>
        </div>
      `,
      footHtml: `
        <div class="hint">Название ветки должно быть не короче 2 символов.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">Save</button>
        </div>
      `,
      onSubmit,
    });

    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({
      title: el("modal-branch-title").value.trim(),
    })));
  }

  function openChatCreateModal(onSubmit) {
    openModal({
      title: "Create Chat",
      subtitle: "Новый чат внутри текущего проекта.",
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Chat Details</div>
          <div class="form-grid" style="margin-top: 12px;">
            <div class="section-title">Title</div>
            <input id="modal-chat-title" class="field" placeholder="New chat title" />
          </div>
        </div>
      `,
      footHtml: `
        <div class="hint">Чат будет создан в выбранном проекте.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">Create Chat</button>
        </div>
      `,
      onSubmit,
    });

    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({
      title: el("modal-chat-title").value.trim(),
    })));
  }

  function openBranchCreateModal(onSubmit) {
    openModal({
      title: "Create Branch",
      subtitle: "Новая ветка для выбранного чата.",
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Branch Details</div>
          <div class="form-grid" style="margin-top: 12px;">
            <div class="section-title">Title</div>
            <input id="modal-new-branch-title" class="field" placeholder="New branch title" />
          </div>
        </div>
      `,
      footHtml: `
        <div class="hint">Ветка будет создана в текущем чате.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">Create Branch</button>
        </div>
      `,
      onSubmit,
    });

    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({
      title: el("modal-new-branch-title").value.trim(),
    })));
  }

  function openConfirmModal({ title, subtitle = "", message, confirmLabel = "Confirm", onSubmit }) {
    openModal({
      title,
      subtitle,
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Confirmation</div>
          <div class="hint" style="margin-top: 8px;">${escapeHtml(message)}</div>
        </div>
      `,
      footHtml: `
        <div class="hint">Действие будет выполнено сразу после подтверждения.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">${escapeHtml(confirmLabel)}</button>
        </div>
      `,
      onSubmit,
    });

    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({})));
  }

  function openSlidePanel(kind, payload = null) {
    state.slidePanel.open = true;
    state.slidePanel.kind = kind;
    state.slidePanel.payload = payload;
    renderSlidePanel();
  }

  function renderSlidePanel() {
    const panel = el("slide-panel");
    const overlay = el("slide-panel-overlay");
    const title = el("slide-panel-title");
    const subtitle = el("slide-panel-subtitle");
    const body = el("slide-panel-body");
    const foot = el("slide-panel-foot");
    const project = state.projects.find((item) => item.id === state.selectedProjectId);

    if (!state.slidePanel.open || !project) {
      clearSlidePanelLayout({ panel, overlay, body, foot });
      return;
    }

    if (state.slidePanel.kind === "memory-settings") {
      const memory = project.projectMemory || {};
      const memoryForm = getMemoryFormModel(memory);
      title.textContent = "Project Memory Settings";
      subtitle.textContent = project.name;
      body.innerHTML = `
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
      foot.innerHTML = `
        <div class="hint">Version: ${memory.version || 0}</div>
        <div class="row">
          <button id="memory-cancel" class="btn secondary">Cancel</button>
          <button id="memory-save" class="btn">Save Memory</button>
        </div>
      `;
      el("memory-cancel").addEventListener("click", closeSlidePanel);
      el("memory-save").addEventListener("click", () => ctx.withUiError(ctx.actions.saveProjectMemory));
    }

    if (state.slidePanel.kind === "project-settings") {
      const apiSettings = project.projectMemory?.preferencesJson?.apiSettings || {};
      const mcpServers = getProjectMcpServers(project);
      const profileOptions = [
        '<option value="">No profile</option>',
        ...state.userProfiles.map((profile) => `<option value="${escapeHtml(profile.id)}"${project.userProfile?.id === profile.id ? " selected" : ""}>${escapeHtml(profile.name)}</option>`),
      ].join("");
      title.textContent = "Project Settings";
      subtitle.textContent = project.name;
      body.innerHTML = '<div class="mini-card">'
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
      foot.innerHTML = '<div class="hint">Project model, API, and MCP connection settings.</div><div class="row"><button id="project-settings-close" class="btn secondary">Close</button><button id="project-settings-save" class="btn">Save Settings</button></div>';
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
    }

    if (state.slidePanel.kind === "mcp-servers") {
      const servers = getProjectMcpServers(project).sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      title.textContent = "MCP Servers";
      subtitle.textContent = project.name;
      body.innerHTML = `
        <div class="mini-card">
          <div class="item-title">Project MCP Connections</div>
          <div class="hint" style="margin-top: 4px;">Подключай MCP серверы для конкретного проекта, включай их по месту и открывай настройки без ручного редактирования JSON.</div>
        </div>
        <div class="mcp-server-list">
          ${servers.length ? servers.map((server) => `
            <div class="mini-card mcp-server-card">
              <div class="mcp-server-head">
                <div>
                  <div class="item-title">${escapeHtml(server.name || "unnamed")}</div>
                  <div class="mcp-server-meta" style="margin-top: 6px;">${renderMcpServerSummary(server)}</div>
                </div>
                <div class="hint">${escapeHtml(server.command || server.url || "No endpoint configured")}</div>
              </div>
              <div class="mcp-server-actions">
                <button class="btn secondary" data-mcp-toggle="${escapeHtml(server.name)}">${server.enabled === false ? "Activate" : "Disable"}</button>
                <button class="btn secondary" data-mcp-settings="${escapeHtml(server.name)}">Settings</button>
                <button class="btn secondary" data-mcp-test="${escapeHtml(server.name)}">Test</button>
                <button class="btn secondary" data-mcp-delete="${escapeHtml(server.name)}">Delete</button>
              </div>
            </div>
          `).join("") : `
            <div class="mini-card">
              <div class="item-title">No MCP servers yet</div>
              <div class="hint" style="margin-top: 4px;">Добавь первый MCP сервер для этого проекта и настрой transport, command или URL.</div>
            </div>
          `}
        </div>
      `;
      foot.innerHTML = `
        <div class="hint">Supported transports: stdio, streamable_http, sse.</div>
        <div class="row">
          <button id="mcp-servers-close" class="btn secondary">Close</button>
          <button id="mcp-servers-add" class="btn">Add Server</button>
        </div>
      `;
      el("mcp-servers-close").addEventListener("click", closeSlidePanel);
      el("mcp-servers-add").addEventListener("click", () => openSlidePanel("mcp-server-settings", { create: true }));
      body.querySelectorAll("[data-mcp-toggle]").forEach((node) => {
        node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.toggleMcpServerEnabled(node.dataset.mcpToggle)));
      });
      body.querySelectorAll("[data-mcp-settings]").forEach((node) => {
        node.addEventListener("click", () => openSlidePanel("mcp-server-settings", { serverName: node.dataset.mcpSettings }));
      });
      body.querySelectorAll("[data-mcp-test]").forEach((node) => {
        node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.testMcpServer(node.dataset.mcpTest)));
      });
      body.querySelectorAll("[data-mcp-delete]").forEach((node) => {
        node.addEventListener("click", () => openConfirmModal({
          title: "Delete MCP Server",
          subtitle: node.dataset.mcpDelete,
          message: `Delete MCP server "${node.dataset.mcpDelete}" from project settings?`,
          confirmLabel: "Delete",
          onSubmit: () => ctx.actions.deleteMcpServer(node.dataset.mcpDelete),
        }));
      });
    }

    if (state.slidePanel.kind === "mcp-server-settings") {
      const payload = state.slidePanel.payload || {};
      const servers = getProjectMcpServers(project);
      const server = payload.create
        ? null
        : servers.find((item) => item.name === payload.serverName) || null;
      const form = getMcpServerForm(server);
      const catalog = payload.catalog || null;
      const tools = Array.isArray(catalog?.tools) ? catalog.tools : [];
      const resources = Array.isArray(catalog?.resources) ? catalog.resources : [];
      const prompts = Array.isArray(catalog?.prompts) ? catalog.prompts : [];

      title.textContent = server ? "MCP Server Settings" : "Add MCP Server";
      subtitle.textContent = server?.name || project.name;
      body.innerHTML = `
        <div class="mini-card">
          <div class="item-title">Connection Setup</div>
          <div class="hint" style="margin-top: 4px;">Для <code>stdio</code> укажи command и args. Для <code>streamable_http</code> и <code>sse</code> укажи URL и, при необходимости, headers.</div>
        </div>
        <div class="panel-grid">
          <div class="form-grid">
            <div class="section-title">Name</div>
            <input id="mcp-server-name" class="field" placeholder="filesystem" value="${escapeHtml(form.name)}" />
          </div>
          <div class="form-grid">
            <div class="section-title">Transport</div>
            <select id="mcp-server-transport" class="select">
              <option value="stdio"${form.transport === "stdio" ? " selected" : ""}>stdio</option>
              <option value="streamable_http"${form.transport === "streamable_http" ? " selected" : ""}>streamable_http</option>
              <option value="sse"${form.transport === "sse" ? " selected" : ""}>sse</option>
            </select>
          </div>
          <div class="form-grid">
            <div class="section-title">Command</div>
            <input id="mcp-server-command" class="field" placeholder="./node_modules/.bin/mcp-server-filesystem" value="${escapeHtml(form.command)}" />
          </div>
          <div class="form-grid">
            <div class="section-title">URL</div>
            <input id="mcp-server-url" class="field" placeholder="http://localhost:3001/mcp" value="${escapeHtml(form.url)}" />
          </div>
          <div class="form-grid">
            <div class="section-title">Working Directory</div>
            <input id="mcp-server-cwd" class="field" placeholder="/workspace/project" value="${escapeHtml(form.cwd)}" />
          </div>
          <div class="form-grid">
            <div class="section-title">Timeout (ms)</div>
            <input id="mcp-server-timeout" class="field" type="number" min="1" placeholder="30000" value="${escapeHtml(form.timeoutMs)}" />
          </div>
          <div class="form-grid" style="grid-column: 1 / -1;">
            <label class="check-row"><input id="mcp-server-enabled" type="checkbox"${form.enabled ? " checked" : ""} /> <span>Server is active for this project</span></label>
            <label class="check-row"><input id="mcp-server-allow-write" type="checkbox"${form.allowWriteTools ? " checked" : ""} /> <span>Allow write-capable MCP tools</span></label>
          </div>
          <div class="form-grid">
            <div class="section-title">Args (JSON array)</div>
            <textarea id="mcp-server-args" class="textarea json-textarea" placeholder='["/workspace/project"]'>${escapeHtml(form.args)}</textarea>
          </div>
          <div class="form-grid">
            <div class="section-title">Headers (JSON object)</div>
            <textarea id="mcp-server-headers" class="textarea json-textarea" placeholder='{"Authorization":"Bearer ..."}'>${escapeHtml(form.headers)}</textarea>
          </div>
          <div class="form-grid" style="grid-column: 1 / -1;">
            <div class="section-title">Env (JSON object)</div>
            <textarea id="mcp-server-env" class="textarea json-textarea" placeholder='{"NODE_ENV":"production"}'>${escapeHtml(form.env)}</textarea>
          </div>
        </div>
        ${server ? `
          <div class="mini-card">
            <div class="item-title">Capabilities</div>
            <div class="kv-grid" style="margin-top: 8px;">
              <div class="kv-row"><div class="kv-label">Tools</div><div class="kv-value">${catalog ? tools.length : "not loaded"}</div></div>
              <div class="kv-row"><div class="kv-label">Resources</div><div class="kv-value">${catalog ? resources.length : "not loaded"}</div></div>
              <div class="kv-row"><div class="kv-label">Prompts</div><div class="kv-value">${catalog ? prompts.length : "not loaded"}</div></div>
            </div>
            <div class="row" style="margin-top: 8px;">
              <button id="mcp-server-load-catalog" class="btn secondary">${catalog ? "Refresh Capabilities" : "Load Capabilities"}</button>
            </div>
            ${catalog ? `
              <div class="hint" style="margin-top: 8px;">Server version: ${escapeHtml(catalog.connection?.serverVersion?.name || "unknown")} ${escapeHtml(catalog.connection?.serverVersion?.version || "")}</div>
              <div class="mcp-capability-list" style="margin-top: 10px;">
                ${tools.length ? tools.map((tool) => `
                  <div class="panel-card mcp-capability-card">
                    <div class="mcp-capability-head">
                      <div>
                        <div class="item-title">${escapeHtml(tool.title || tool.name || "Tool")}</div>
                        <div class="mcp-server-meta" style="margin-top: 6px;">${renderMcpToolSummary(tool)}</div>
                      </div>
                    </div>
                    <div class="hint">${escapeHtml(tool.description || "No description")}</div>
                  </div>
                `).join("") : `
                  <div class="panel-card">
                    <div class="item-title">No tools</div>
                    <div class="hint" style="margin-top: 4px;">Этот MCP сервер не вернул tools catalog.</div>
                  </div>
                `}
                ${(resources.length || prompts.length) ? `
                  <div class="panel-card">
                    <div class="item-title">Other Capabilities</div>
                    <div class="hint" style="margin-top: 4px;">Resources: ${resources.length}. Prompts: ${prompts.length}.</div>
                  </div>
                ` : ""}
              </div>
            ` : `
              <div class="hint" style="margin-top: 8px;">Нажми Load Capabilities, чтобы увидеть, какие tools, resources и prompts реально отдает этот MCP сервер.</div>
            `}
          </div>
        ` : ""}
      `;
      foot.innerHTML = `
        <div class="hint">Настройки сохраняются в project memory preferences и сразу используются worker-ом для следующих run.</div>
        <div class="row">
          <button id="mcp-server-back" class="btn secondary">Back</button>
          <button id="mcp-server-save" class="btn">${server ? "Save Changes" : "Add Server"}</button>
        </div>
      `;
      el("mcp-server-back").addEventListener("click", () => openSlidePanel("mcp-servers"));
      el("mcp-server-save").addEventListener("click", () => ctx.withUiError(ctx.actions.saveMcpServerSettings));
      if (server && el("mcp-server-load-catalog")) {
        el("mcp-server-load-catalog").addEventListener("click", () => ctx.withUiError(() => ctx.actions.loadMcpServerCatalog(server.name)));
      }
    }

    if (state.slidePanel.kind === "user-profile-settings") {
      const payload = state.slidePanel.payload || {};
      const profile = payload.create
        ? null
        : state.userProfiles.find((item) => item.id === payload.profileId) || project.userProfile || null;
      const profileForm = profileToForm(profile);

      title.textContent = profile ? "User Profile Settings" : "Create User Profile";
      subtitle.textContent = profile ? profile.name : project.name;
      body.innerHTML = '<div class="mini-card">'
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
      foot.innerHTML = '<div class="hint">Профиль пользователя применяется поверх project memory.</div><div class="row"><button id="profile-close" class="btn secondary">Close</button><button id="profile-save" class="btn">Save Profile</button></div>';
      el("profile-close").addEventListener("click", closeSlidePanel);
      el("profile-save").addEventListener("click", () => ctx.withUiError(ctx.actions.saveUserProfile));
      body.querySelectorAll("[data-profile-template]").forEach((node) => {
        node.addEventListener("click", () => {
          const template = profileTemplates[node.dataset.profileTemplate];
          if (template) {
            fillProfileForm(template);
          }
        });
      });
    }

    if (state.slidePanel.kind === "task-detail") {
      const run = state.slidePanel.payload;
      if (!run) {
        closeSlidePanel();
        return;
      }
      const task = run.task || null;

      title.textContent = "Task Detail";
      subtitle.textContent = `Run ${run.id.slice(0, 8)}`;
      body.innerHTML = '<div class="panel-grid">'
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
      foot.innerHTML = '<div class="hint">Detailed run view powered by the universal slide panel.</div><div class="row"><button id="task-detail-close" class="btn secondary">Close</button></div>';
      el("task-detail-close").addEventListener("click", closeSlidePanel);
    }

    if (state.slidePanel.kind === "task-state-detail") {
      const task = state.slidePanel.payload;
      if (!task) {
        closeSlidePanel();
        return;
      }
      const latestTaskRun = state.runs.find((item) => item.taskId === task.id) || null;

      title.textContent = "Task State Machine";
      subtitle.textContent = task.title || "Task";
      body.innerHTML = '<div class="panel-grid">'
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
        + '</div><div class="mini-card"><div class="item-title">Steps</div><div style="margin-top: 8px;">'
        + `${renderTaskStepsMarkup(task)}</div></div>`;
      foot.innerHTML = '<div class="hint">Manage the task state machine directly from this panel.</div><div class="row"><button id="task-state-close" class="btn secondary">Close</button>'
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

    if (state.slidePanel.kind === "file-preview") {
      const file = state.slidePanel.payload;
      if (!file) {
        closeSlidePanel();
        return;
      }

      title.textContent = "File Preview";
      subtitle.textContent = file.path;
      body.innerHTML = '<div class="mini-card">'
        + `<div class="item-title">${escapeHtml(file.path)}</div>`
        + `<div class="hint" style="margin-top: 6px;">source: ${escapeHtml(file.source || "unknown")} | exists: ${file.exists ? "yes" : "no"}</div>`
        + `</div><div class="preview-box">${escapeHtml(file.contentText || "")}</div>`;
      foot.innerHTML = '<div class="hint">Preview opened from workspace tree.</div><div class="row"><button id="file-preview-close" class="btn secondary">Close</button></div>';
      el("file-preview-close").addEventListener("click", closeSlidePanel);
    }

    if (state.slidePanel.kind === "message-detail") {
      const message = state.slidePanel.payload;
      if (!message) {
        closeSlidePanel();
        return;
      }

      title.textContent = "Message Detail";
      subtitle.textContent = `Message ${message.seqNo}`;
      body.innerHTML = '<div class="mini-card"><div class="kv-grid">'
        + `<div class="kv-row"><div class="kv-label">Role</div><div class="kv-value">${escapeHtml(message.role)}</div></div>`
        + `<div class="kv-row"><div class="kv-label">Seq</div><div class="kv-value">${escapeHtml(message.seqNo)}</div></div>`
        + `<div class="kv-row"><div class="kv-label">Run</div><div class="kv-value">${escapeHtml(message.runId || "manual")}</div></div>`
        + `<div class="kv-row"><div class="kv-label">Kind</div><div class="kv-value">${escapeHtml(message.kind || "message")}</div></div>`
        + `</div></div><div class="preview-box">${escapeHtml(message.contentText || "")}</div>`;
      foot.innerHTML = '<div class="hint">Message detail in slide panel.</div><div class="row"><button id="message-detail-close" class="btn secondary">Close</button></div>';
      el("message-detail-close").addEventListener("click", closeSlidePanel);
    }

    panel.classList.add("open");
    overlay.classList.add("open");
  }

  function renderWorkspaceNodes(nodes = []) {
    if (!nodes.length) {
      return '<div class="empty">Workspace is empty.</div>';
    }

    return nodes.map((node) => {
      const icon = node.type === "directory" ? "▾" : "·";
      const kind = node.type === "directory" ? "dir" : "file";
      const children = Array.isArray(node.children) && node.children.length
        ? `<div class="tree-children">${renderWorkspaceNodes(node.children)}</div>`
        : "";
      const openPreviewAction = node.type === "file"
        ? ` data-file-path="${escapeHtml(node.path)}"`
        : "";

      return '<div class="file-node">'
        + `<div class="tree-row"${openPreviewAction}>`
        + `<span class="tree-toggle">${icon}</span>`
        + `<span class="tree-name">${escapeHtml(node.name)}</span>`
        + `<span class="tree-type">${kind}</span>`
        + "</div>"
        + children
        + "</div>";
    }).join("");
  }

  function renderProjectTabs() {
    const root = el("project-tabs");
    root.innerHTML = renderTopbarTabs(state.projects, state.selectedProjectId);

    root.querySelectorAll("[data-project-id]").forEach((node) => {
      node.addEventListener("click", () => {
        state.selectedProjectId = node.dataset.projectId;
        state.selectedChatId = null;
        state.selectedBranchId = null;
        ctx.withUiError(async () => {
          await ctx.actions.refreshProjectScope();
          if (state.selectedChatId) await ctx.actions.refreshChatScope();
          if (state.selectedBranchId) await ctx.actions.refreshBranchScope();
        });
      });
    });

    el("show-project-create").addEventListener("click", ctx.actions.openCreateProjectPrompt);
  }

  function renderProjectDetail() {
    const project = state.projects.find((item) => item.id === state.selectedProjectId);
    const root = el("project-detail");

    if (!project) {
      root.innerHTML = renderProjectDetailCard(null);
      el("current-project").textContent = "none";
      return;
    }

    el("current-project").textContent = project.name;
    root.innerHTML = renderProjectDetailCard(project);
    el("open-project-settings").addEventListener("click", () => openSlidePanel("project-settings"));
  }

  function renderWorkspacePanel() {
    const root = el("workspace-panel");
    const project = state.projects.find((item) => item.id === state.selectedProjectId);

    document.querySelectorAll("[data-sidebar-view]").forEach((node) => {
      const active = node.dataset.sidebarView === state.sidebarView;
      node.classList.toggle("active", active);
      node.setAttribute("aria-selected", active ? "true" : "false");
    });

    if (!project) {
      root.innerHTML = '<div class="empty">Выбери проект, чтобы увидеть workspace, память и настройки.</div>';
      return;
    }

    const memory = project.projectMemory || {};
    const workspace = project.workspace || {};
    const recentTasks = state.tasks.slice(0, 5);

    if (state.sidebarView === "memory") {
      const decisionsCount = Array.isArray(memory.projectDecisionsJson) ? memory.projectDecisionsJson.length : 0;
      const knowledgeCount = Array.isArray(memory.knowledgeJson) ? memory.knowledgeJson.length : 0;
      const preferenceCount = memory.preferencesJson && typeof memory.preferencesJson === "object"
        ? Object.keys(memory.preferencesJson).length
        : 0;

      root.innerHTML = `
        <div class="mini-card">
          <div class="item-title">Project Memory Snapshot</div>
          <div class="kv-grid" style="margin-top: 12px;">
            <div class="kv-row"><div class="kv-label">Version</div><div class="kv-value">${memory.version || 0}</div></div>
            <div class="kv-row"><div class="kv-label">Preferences</div><div class="kv-value">${preferenceCount}</div></div>
            <div class="kv-row"><div class="kv-label">Decisions</div><div class="kv-value">${decisionsCount}</div></div>
            <div class="kv-row"><div class="kv-label">Knowledge items</div><div class="kv-value">${knowledgeCount}</div></div>
          </div>
        </div>
        <div class="mini-card">
          <div class="item-title">Memory Settings</div>
          <div class="hint" style="margin-top: 8px;">Подробные настройки памяти теперь открываются в slide panel справа.</div>
          <button id="open-memory-settings" class="btn" style="margin-top: 8px;">Open Memory Settings</button>
        </div>
      `;
      el("open-memory-settings").addEventListener("click", () => openSlidePanel("memory-settings"));
      return;
    }

    if (state.sidebarView === "profiles") {
      const activeProfileId = project.userProfile?.id || "";
      const profileCards = state.userProfiles.length
        ? state.userProfiles.map((profile) => `
            <div class="mini-card">
              <div class="row space-between gap-sm">
                <div>
                  <div class="item-title">${escapeHtml(profile.name)}</div>
                  <div class="item-meta">${escapeHtml(profile.description || "No description")}</div>
                </div>
                <div class="hint">${profile.id === activeProfileId ? "active" : ""}</div>
              </div>
              <div class="row" style="margin-top: 8px;">
                <button class="btn secondary" data-profile-open="${profile.id}">Open</button>
                <button class="btn secondary" data-profile-assign="${profile.id}">Use In Project</button>
              </div>
            </div>
          `).join("")
        : '<div class="empty">Профилей пока нет.</div>';

      root.innerHTML = `
        <div class="mini-card">
          <div class="item-title">User Profiles</div>
          <div class="hint" style="margin-top: 8px;">Профиль пользователя задает язык, стиль, формат ответа и ограничения поверх памяти проекта.</div>
          <div class="row" style="margin-top: 8px;">
            <button id="profiles-create" class="btn">New Profile</button>
          </div>
        </div>
        ${profileCards}
      `;

      if (el("profiles-create")) {
        el("profiles-create").addEventListener("click", () => openSlidePanel("user-profile-settings", { create: true }));
      }

      root.querySelectorAll("[data-profile-open]").forEach((node) => {
        node.addEventListener("click", () => openSlidePanel("user-profile-settings", { profileId: node.dataset.profileOpen }));
      });

      root.querySelectorAll("[data-profile-assign]").forEach((node) => {
        node.addEventListener("click", () => {
          ctx.withUiError(async () => {
            const updatedProject = await ctx.api.request(`/projects/${project.id}/settings`, {
              method: "PATCH",
              body: JSON.stringify({
                userProfileId: node.dataset.profileAssign,
              }),
            });

            state.projects = state.projects.map((item) => (item.id === project.id ? updatedProject : item));
            renderProjectDetail();
            renderWorkspacePanel();
            setBanner("Profile attached to project.", "success");
          });
        });
      });
      return;
    }

    if (state.sidebarView === "settings") {
      root.innerHTML = `
        <div class="mini-card">
          <div class="item-title">Agent Settings</div>
          <div class="kv-grid" style="margin-top: 12px;">
            <div class="kv-row"><div class="kv-label">Model</div><div class="kv-value">${escapeHtml(project.defaultModel)}</div></div>
            <div class="kv-row"><div class="kv-label">Policy</div><div class="kv-value">${escapeHtml(project.policyMode)}</div></div>
            <div class="kv-row"><div class="kv-label">Context</div><div class="kv-value">${escapeHtml(project.defaultContextStrategy)}</div></div>
            <div class="kv-row"><div class="kv-label">Compression</div><div class="kv-value">${project.enableContextCompression ? "enabled" : "disabled"}</div></div>
            <div class="kv-row"><div class="kv-label">Recent limit</div><div class="kv-value">${project.defaultRecentMessagesLimit}</div></div>
          </div>
        </div>
        <div class="mini-card">
          <div class="item-title">Workspace Runtime</div>
          <div class="kv-grid" style="margin-top: 12px;">
            <div class="kv-row"><div class="kv-label">Driver</div><div class="kv-value">${escapeHtml(workspace.storageDriver || "n/a")}</div></div>
            <div class="kv-row"><div class="kv-label">Runtime</div><div class="kv-value">${escapeHtml(workspace.runtimeProfile || "n/a")}</div></div>
            <div class="kv-row"><div class="kv-label">Status</div><div class="kv-value">${escapeHtml(workspace.status || "n/a")}</div></div>
          </div>
        </div>
      `;
      return;
    }

    if (state.sidebarView === "tasks") {
      root.innerHTML = recentTasks.length
        ? recentTasks.map((task) => `
            <div class="mini-card">
              <div class="row space-between gap-sm"><div class="item-title">${escapeHtml(task.title)}</div>${taskStateBadges(task)}</div>
              <div class="item-meta">stage: ${escapeHtml(task.stage)} | status: ${escapeHtml(task.status)}</div>
              <div class="hint" style="margin-top: 8px;">current: ${escapeHtml(task.currentStep || "n/a")}</div>
              <div class="row" style="margin-top: 8px;">
                <button class="btn secondary" data-task-open="${task.id}">Open</button>
                ${taskNeedsPlanConfirmation(task) ? `<button class="btn" data-task-confirm="${task.id}">Confirm Plan</button>` : ""}
                <button class="btn secondary" data-task-pause="${task.id}">Pause</button>
                <button class="btn secondary" data-task-resume="${task.id}">Resume</button>
                <button class="btn secondary" data-task-done="${task.id}">Done</button>
                <button class="btn secondary" data-task-blocked="${task.id}">Blocked</button>
                <button class="btn secondary" data-task-execution="${task.id}">Back To Execution</button>
              </div>
            </div>
          `).join("")
        : '<div class="empty">Для проекта пока нет задач в выбранной ветке.</div>';

      root.querySelectorAll("[data-task-open]").forEach((node) => {
        node.addEventListener("click", () => {
          const task = state.tasks.find((item) => item.id === node.dataset.taskOpen);
          if (task) {
            openSlidePanel("task-state-detail", task);
          }
        });
      });
      root.querySelectorAll("[data-task-confirm]").forEach((node) => {
        node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.confirmTaskPlan(node.dataset.taskConfirm)));
      });
      root.querySelectorAll("[data-task-done]").forEach((node) => {
        node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.updateTaskStage(node.dataset.taskDone, "done")));
      });
      root.querySelectorAll("[data-task-pause]").forEach((node) => {
        node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.pauseTask(node.dataset.taskPause)));
      });
      root.querySelectorAll("[data-task-resume]").forEach((node) => {
        node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.resumeTask(node.dataset.taskResume)));
      });
      root.querySelectorAll("[data-task-blocked]").forEach((node) => {
        node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.updateTaskStage(node.dataset.taskBlocked, "blocked")));
      });
      root.querySelectorAll("[data-task-execution]").forEach((node) => {
        node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.updateTaskStage(node.dataset.taskExecution, "execution")));
      });
      return;
    }

    root.innerHTML = `
      <div class="mini-card">
        <div class="item-title">Workspace Files</div>
        <div class="hint" style="margin-top: 8px;">source: ${escapeHtml(state.workspaceTree?.source || "unknown")} | exists: ${state.workspaceTree?.exists ? "yes" : "no"}</div>
        <div class="file-tree" style="margin-top: 12px;">
          ${renderWorkspaceNodes(state.workspaceTree?.items || [])}
        </div>
      </div>
      <div class="mini-card">
        <div class="item-title">Workspace Runtime</div>
        <div class="hint" style="margin-top: 8px;">storage: ${escapeHtml(workspace.storageDriver || "n/a")} | runtime: ${escapeHtml(workspace.runtimeProfile || "n/a")} | status: ${escapeHtml(workspace.status || "n/a")}</div>
        <div class="hint" style="margin-top: 8px;">root: ${escapeHtml(state.workspaceTree?.rootPath || workspace.rootPath || "not resolved yet")}</div>
      </div>
    `;
    root.querySelectorAll("[data-file-path]").forEach((node) => {
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        ctx.withUiError(() => ctx.actions.openFilePreview(node.dataset.filePath));
      });
    });
  }

  function renderChats() {
    const root = el("chats");
    if (!state.selectedProjectId) {
      root.innerHTML = '<div class="empty">Сначала выбери проект.</div>';
      return;
    }

    if (!state.chats.length) {
      root.innerHTML = '<div class="empty">У проекта пока нет чатов.</div>';
      return;
    }

    root.innerHTML = state.chats.map((chat) => `
      <div class="item ${chat.id === state.selectedChatId ? "active" : ""}" data-chat-id="${chat.id}">
        <div class="item-title">${escapeHtml(chat.title)}</div>
        <div class="item-meta">branches: ${chat.branches?.length ?? 0}</div>
      </div>
    `).join("");

    root.querySelectorAll("[data-chat-id]").forEach((node) => {
      node.addEventListener("click", () => {
        state.selectedChatId = node.dataset.chatId;
        state.selectedBranchId = null;
        state.messagesView.initialized = false;
        state.messagesView.lastMessageKey = "";
        ctx.withUiError(async () => {
          await ctx.actions.refreshChatScope();
          if (state.selectedBranchId) {
            await ctx.actions.refreshBranchScope();
          }
        });
      });
    });
  }

  function renderBranches() {
    const root = el("branches");
    if (!state.selectedChatId) {
      root.innerHTML = '<div class="empty">Выбери чат проекта.</div>';
      return;
    }

    if (!state.branches.length) {
      root.innerHTML = '<div class="empty">Для чата пока нет веток.</div>';
      return;
    }

    root.innerHTML = state.branches.map((branch) => `
      <div class="item ${branch.id === state.selectedBranchId ? "active" : ""}" data-branch-id="${branch.id}">
        <div class="row space-between gap-sm">
          <div class="item-title">${escapeHtml(branch.title)}</div>
          <button class="icon-btn" data-branch-rename="${branch.id}" title="Rename branch">✎</button>
        </div>
        <div class="item-meta">messages: ${branch.messageCount} | status: ${escapeHtml(branch.status)}</div>
      </div>
    `).join("");

    root.querySelectorAll("[data-branch-id]").forEach((node) => {
      node.addEventListener("click", () => {
        state.selectedBranchId = node.dataset.branchId;
        state.messagesView.initialized = false;
        state.messagesView.lastMessageKey = "";
        ctx.withUiError(() => ctx.actions.refreshBranchScope());
      });
    });

    root.querySelectorAll("[data-branch-rename]").forEach((node) => {
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        ctx.withUiError(() => ctx.actions.renameBranch(node.dataset.branchRename));
      });
    });
  }

  function renderMessages() {
    const root = el("messages");
    const branch = state.branches.find((item) => item.id === state.selectedBranchId);
    const chat = state.chats.find((item) => item.id === state.selectedChatId);

    el("current-chat").textContent = chat?.title || "none";
    el("current-branch").textContent = branch?.title || "none";
    el("hero-title").textContent = branch ? branch.title : "Project Chat";
    el("hero-subtitle").textContent = branch
      ? `Ветка проекта: ${branch.status} | messages: ${branch.messageCount}`
      : "Выбери проект, затем чат и ветку.";

    if (!state.selectedBranchId) {
      root.innerHTML = '<div class="empty">Здесь появится переписка выбранной ветки проекта.</div>';
      return;
    }

    if (!state.messages.length) {
      root.innerHTML = '<div class="empty">В этой ветке пока нет сообщений.</div>';
      state.messagesView.initialized = true;
      state.messagesView.lastMessageKey = "";
      return;
    }

    root.innerHTML = state.messages.map((message) => renderMessageCard(message)).join("");

    const latestMessage = state.messages[state.messages.length - 1];
    const nextMessageKey = latestMessage ? `${latestMessage.id}:${state.messages.length}` : "";
    const shouldAutoScroll = !state.messagesView.initialized || state.messagesView.lastMessageKey !== nextMessageKey;

    state.messagesView.initialized = true;
    state.messagesView.lastMessageKey = nextMessageKey;

    root.querySelectorAll("[data-message-open]").forEach((node) => {
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        const message = state.messages.find((item) => item.id === node.dataset.messageOpen);
        if (message) {
          openSlidePanel("message-detail", message);
        }
      });
    });

    root.querySelectorAll("[data-message-fork]").forEach((node) => {
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        ctx.withUiError(() => ctx.actions.createChatFromMessage(node.dataset.messageFork));
      });
    });

    root.querySelectorAll("[data-message-delete]").forEach((node) => {
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        openConfirmModal({
          title: "Delete Message",
          subtitle: "Message action",
          message: "Delete this message?",
          confirmLabel: "Delete",
          onSubmit: async () => {
            await ctx.actions.deleteMessage(node.dataset.messageDelete);
          },
        });
      });
    });

    if (shouldAutoScroll) {
      root.scrollTop = root.scrollHeight;
    }
  }

  function renderRuns() {
    const root = el("runs");
    const task = currentBranchTask(state);

    if (!state.selectedBranchId) {
      root.innerHTML = '<div class="empty">Справа будет таймлайн выполнения после выбора ветки.</div>';
      renderTaskStatus();
      return;
    }

    if (!task && !state.runs.length) {
      root.innerHTML = '<div class="empty">У текущей ветки пока нет задачи и run-ов.</div>';
      renderTaskStatus();
      return;
    }

    const taskCard = task ? renderTaskCard(task, {
      taskBadges: taskStateBadges(task),
      needsPlanConfirmation: taskNeedsPlanConfirmation(task),
      canMarkDone: canMarkTaskDone(task),
      canMarkBlocked: canMarkTaskBlocked(task),
      canReturnToExecution: canSendTaskBackToExecution(task),
      stepsMarkup: renderTaskStepsMarkup(task),
    }) : "";

    const runsMarkup = state.runs.map((run) => renderRunCard(run, {
      runStatusClass,
      workerPhaseLabel,
    })).join("");

    root.innerHTML = taskCard + (runsMarkup || '<div class="empty">Run-ов для текущей задачи пока нет.</div>');

    root.querySelectorAll("[data-run-id]").forEach((node) => {
      node.addEventListener("click", () => {
        const run = state.runs.find((item) => item.id === node.dataset.runId);
        if (run) {
          openSlidePanel("task-detail", run);
        }
      });
    });

    root.querySelectorAll("[data-current-task-open]").forEach((node) => {
      node.addEventListener("click", () => {
        if (task) {
          openSlidePanel("task-state-detail", task);
        }
      });
    });
    root.querySelectorAll("[data-task-confirm]").forEach((node) => {
      node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.confirmTaskPlan(node.dataset.taskConfirm)));
    });
    root.querySelectorAll("[data-task-status]").forEach((node) => {
      node.addEventListener("click", () => {
        if (!task) return;
        ctx.withUiError(() => ctx.actions.updateTaskStage(task.id, node.dataset.taskStatus));
      });
    });
    root.querySelectorAll("[data-task-pause]").forEach((node) => {
      node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.pauseTask(node.dataset.taskPause)));
    });
    root.querySelectorAll("[data-task-resume]").forEach((node) => {
      node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.resumeTask(node.dataset.taskResume)));
    });

    renderTaskStatus();
  }

  function renderTaskStatus() {
    const task = currentBranchTask(state);
    const currentRun = state.runs[0] || null;
    const taskTitle = el("task-title");
    const taskSubtitle = el("task-subtitle");
    const taskDot = el("task-dot");
    const taskStatus = el("task-status");
    const taskProgress = el("task-progress");
    const taskHint = el("task-hint");

    if (!task && !currentRun) {
      taskTitle.textContent = "No active task";
      taskSubtitle.textContent = "Запусти run для текущей ветки проекта.";
      taskDot.className = "dot";
      taskStatus.textContent = "idle";
      taskProgress.style.width = "0%";
      taskHint.textContent = "Ожидание новой задачи.";
      return;
    }

    if (task) {
      taskTitle.innerHTML = escapeHtml(task.title) + taskStateBadges(task);
      taskSubtitle.textContent = `stage: ${task.stage} | step: ${task.currentStep || "n/a"}`;
      taskDot.className = `dot ${runStatusClass(task.status === "done" ? "completed" : task.status === "failed" ? "failed" : task.status === "blocked" ? "queued" : task.status === "paused" ? "paused" : currentRun?.status || "queued")}`;
      taskStatus.textContent = task.stage;
      taskProgress.style.width = `${taskStageProgress(task.stage)}%`;
      taskHint.textContent = task.status === "paused"
        ? "Задача на паузе. Resume восстановит текущий контекст и шаг."
        : taskNeedsPlanConfirmation(task)
          ? "План сформирован. Подтверди его, чтобы агент начал выполнение."
          : currentRun && (currentRun.status === "queued" || currentRun.status === "running")
            ? `Worker phase: ${workerPhaseLabel(currentRun)} | expected: ${task.expectedAction || "n/a"}`
            : `Expected action: ${task.expectedAction || "n/a"}`;
      return;
    }

    taskTitle.textContent = `Run ${currentRun.id.slice(0, 8)}`;
    taskSubtitle.textContent = `phase: ${workerPhaseLabel(currentRun)} | model: ${currentRun.model}`;
    taskDot.className = `dot ${runStatusClass(currentRun.status)}`;
    taskStatus.textContent = currentRun.status === "running" ? workerPhaseLabel(currentRun) : currentRun.status;
    taskProgress.style.width = `${progressByRun(currentRun)}%`;
    taskHint.textContent = currentRun.status === "completed"
      ? "Worker завершил задачу и записал результат в чат."
      : currentRun.status === "paused"
        ? "Run остановлен паузой. После Resume можно продолжить задачу с сохранённым контекстом."
        : currentRun.status === "failed"
          ? "Run завершился ошибкой. Проверь очередь, worker и sandbox."
          : currentRun.status === "running"
            ? `Worker сейчас на этапе: ${workerPhaseLabel(currentRun)}.`
            : "Задача поставлена в очередь и ждёт worker.";
  }

  return {
    closeSlidePanel,
    closeModal,
    openBranchCreateModal,
    openSlidePanel,
    openBranchRenameModal,
    openChatCreateModal,
    openConfirmModal,
    openProjectModal,
    renderBranches,
    renderChats,
    renderComposerStatus,
    renderMessages,
    renderProjectDetail,
    renderProjectTabs,
    renderRuns,
    renderSlidePanel,
    renderTaskStatus,
    renderWorkspacePanel,
    setBanner,
    setComposerState,
  };
}
