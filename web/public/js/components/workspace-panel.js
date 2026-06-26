import { escapeHtml } from "../utils.js";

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

export function renderWorkspacePanelView({
  ctx,
  state,
  root,
  el,
  openSlidePanel,
  openConfirmModal,
  taskStateBadges,
  taskNeedsPlanConfirmation,
  renderTaskWorkflowWorkspaceView,
  workflowBadgeClass,
  workflowStatusLabel,
  workflowExecutionBadgeClass,
  getLatestWorkflowExecution,
  taskRequiresWorkflowInput,
  renderProjectDetail,
  renderWorkspacePanel,
  setBanner,
}) {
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
  const workflows = [...state.taskWorkflows].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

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

  if (state.sidebarView === "lifecycle") {
    renderTaskWorkflowWorkspaceView({
      project,
      workflows,
      state,
      root,
      el,
      openSlidePanel,
      openConfirmModal,
      workflowBadgeClass,
      workflowStatusLabel,
      workflowExecutionBadgeClass,
      getLatestWorkflowExecution,
      taskRequiresWorkflowInput,
      ctx,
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
