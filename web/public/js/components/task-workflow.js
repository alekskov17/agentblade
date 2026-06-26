import { escapeHtml } from "../utils.js";
import { currentBranchTask } from "../state.js";

export function renderTaskWorkflowEditorPanel({
  project,
  definition,
  model,
  executions,
  waitingExecution,
  titleNode,
  subtitleNode,
  bodyNode,
  footNode,
  panel,
  overlay,
  el,
  closeSlidePanel,
  bindWorkflowStateMapEditor,
  bindWorkflowNodeInspector,
  bindWorkflowEdgeInspector,
  bindTaskWorkflowEditorPreview,
  workflowStatusLabel,
  defaultTaskWorkflowStateMap,
  workflowStateMapStages,
  jsonText,
  renderWorkflowExecutionSummary,
  ctx,
}) {
  titleNode.textContent = "Task Lifecycle Editor";
  subtitleNode.textContent = definition.name;
  bodyNode.innerHTML = `
    <div class="mini-card">
      <div class="item-title">Workflow Definition</div>
      <div class="hint" style="margin-top: 4px;">MVP-редактор 5 фазы: метаданные, узлы, переходы, state map и публикация без canvas.</div>
      <div class="kv-grid" style="margin-top: 12px;">
        <div class="kv-row"><div class="kv-label">Status</div><div class="kv-value">${escapeHtml(workflowStatusLabel(definition))}</div></div>
        <div class="kv-row"><div class="kv-label">Versions</div><div class="kv-value">${definition._count?.versions || 0}</div></div>
        <div class="kv-row"><div class="kv-label">Executions</div><div class="kv-value">${definition._count?.executions || 0}</div></div>
        <div class="kv-row"><div class="kv-label">Editing</div><div class="kv-value">${escapeHtml(model.editableVersion?.status || "draft")}</div></div>
      </div>
    </div>
    <div class="panel-grid">
      <div class="form-grid">
        <div class="section-title">Name</div>
        <input id="task-workflow-name" class="field" value="${escapeHtml(definition.name || "")}" />
      </div>
      <div class="form-grid">
        <div class="section-title">Slug</div>
        <input id="task-workflow-slug" class="field" value="${escapeHtml(definition.slug || "")}" />
      </div>
      <div class="form-grid" style="grid-column: 1 / -1;">
        <div class="section-title">Description</div>
        <textarea id="task-workflow-description" class="textarea" placeholder="Что делает этот lifecycle">${escapeHtml(definition.description || "")}</textarea>
      </div>
      <div class="form-grid">
        <div class="section-title">Graph Meta (JSON object)</div>
        <textarea id="task-workflow-graph-meta" class="textarea json-textarea" placeholder='{"version":1,"startNodeKey":"start"}'>${escapeHtml(jsonText(model.meta, { version: 1, startNodeKey: "start" }))}</textarea>
      </div>
      <div class="form-grid">
        <div class="section-title">Top Level State Map (JSON object)</div>
        <textarea id="task-workflow-state-map" class="textarea json-textarea" placeholder='{"planning":"plan"}'>${escapeHtml(jsonText(model.stateMap, defaultTaskWorkflowStateMap()))}</textarea>
      </div>
      <div class="form-grid" style="grid-column: 1 / -1;">
        <div class="section-title">Top Level State Binding</div>
        <div class="panel-grid">
          ${workflowStateMapStages().map((stage) => `
            <div class="form-grid">
              <div class="section-title">${escapeHtml(stage)}</div>
              <select id="task-workflow-state-map-${escapeHtml(stage)}" class="select">
                <option value="">none</option>
                ${model.nodes.map((node) => `<option value="${escapeHtml(node.key)}"${model.stateMap?.[stage] === node.key ? " selected" : ""}>${escapeHtml(node.key)}</option>`).join("")}
              </select>
            </div>
          `).join("")}
        </div>
      </div>
      <div class="form-grid" style="grid-column: 1 / -1;">
        <div class="section-title">Visual Builder</div>
        <div class="hint" style="margin-top: 4px;">Phase 5B: graphical builder on React Flow. Canvas syncs with the JSON model below and with the typed inspectors.</div>
        <div id="task-workflow-visual-builder" class="task-workflow-visual-builder-host" style="margin-top: 10px;"></div>
      </div>
      <div class="form-grid" style="grid-column: 1 / -1;">
        <div class="section-title">Node Catalog</div>
        <div class="row" style="margin-bottom: 8px;">
          <select id="task-workflow-selected-node-picker" class="select" style="flex: 1 1 auto;">
            ${model.nodes.map((node, index) => `<option value="${escapeHtml(node.key)}"${index === 0 ? " selected" : ""}>${escapeHtml(node.key)} · ${escapeHtml(node.type || "type")}</option>`).join("")}
          </select>
          <button id="task-workflow-add-node" class="btn secondary" type="button">Add Node</button>
          <button id="task-workflow-remove-node" class="btn secondary" type="button">Remove Node</button>
        </div>
        <div id="task-workflow-node-inspector"></div>
      </div>
      <div class="form-grid" style="grid-column: 1 / -1;">
        <div class="section-title">Edge Catalog</div>
        <div class="row" style="margin-bottom: 8px;">
          <select id="task-workflow-selected-edge-picker" class="select" style="flex: 1 1 auto;">
            ${model.edges.map((edge, index) => {
              const key = edge.key || `${edge.from}-${edge.to}`;
              return `<option value="${escapeHtml(key)}"${index === 0 ? " selected" : ""}>${escapeHtml(key)}</option>`;
            }).join("")}
          </select>
          <button id="task-workflow-add-edge" class="btn secondary" type="button">Add Edge</button>
          <button id="task-workflow-remove-edge" class="btn secondary" type="button">Remove Edge</button>
        </div>
        <div id="task-workflow-edge-inspector"></div>
      </div>
      <details class="form-grid" style="grid-column: 1 / -1;">
        <summary class="section-title" style="cursor: pointer;">Raw JSON Model</summary>
        <div class="panel-grid" style="margin-top: 12px;">
          <div class="form-grid">
            <div class="section-title">Nodes (JSON array)</div>
            <textarea id="task-workflow-nodes" class="textarea json-textarea" placeholder='[{"key":"start","type":"start"}]'>${escapeHtml(jsonText(model.nodes, []))}</textarea>
          </div>
          <div class="form-grid">
            <div class="section-title">Edges (JSON array)</div>
            <textarea id="task-workflow-edges" class="textarea json-textarea" placeholder='[{"from":"start","to":"plan"}]'>${escapeHtml(jsonText(model.edges, []))}</textarea>
          </div>
          <div class="form-grid">
            <div class="section-title">Graph Preview</div>
            <textarea id="task-workflow-graph-preview" class="textarea json-textarea" readonly></textarea>
          </div>
          <div class="form-grid">
            <div class="section-title">State Map Preview</div>
            <textarea id="task-workflow-state-map-preview" class="textarea json-textarea" readonly>${escapeHtml(jsonText(model.stateMap, defaultTaskWorkflowStateMap()))}</textarea>
          </div>
        </div>
      </details>
      <div id="task-workflow-validation" class="mini-card" style="grid-column: 1 / -1;"></div>
      ${waitingExecution ? `
        <div class="form-grid" style="grid-column: 1 / -1;">
          <div class="section-title">Submit Waiting User Input</div>
          <div class="hint" style="margin-top: 4px;">Execution waits at node ${escapeHtml(waitingExecution.currentNodeKey || "n/a")}. Submit input to unblock task and start continuation run.</div>
          <textarea id="task-workflow-user-input-editor" class="textarea" placeholder="Provide the missing details for this workflow execution"></textarea>
          <div class="row" style="margin-top: 8px;">
            <button id="task-workflow-submit-input-editor" class="btn">Submit User Input</button>
          </div>
        </div>
      ` : ""}
      <div class="form-grid" style="grid-column: 1 / -1;">
        <div class="section-title">Execution Timeline</div>
        <div class="hint" style="margin-top: 4px;">Последние runtime executions этого lifecycle definition.</div>
        <div id="task-workflow-executions" class="stack" style="margin-top: 10px;">
          ${executions.length ? executions.slice(0, 5).map((execution) => renderWorkflowExecutionSummary(execution)).join("") : '<div class="mini-card"><div class="item-title">No executions yet</div><div class="hint" style="margin-top: 4px;">После запуска task через назначенный workflow здесь появится история исполнения и waiting nodes.</div></div>'}
        </div>
      </div>
    </div>
  `;
  footNode.innerHTML = `
    <div class="hint">Сначала сохраняй draft, затем publish. После publish workflow можно назначить активным для проекта.</div>
    <div class="row">
      <button id="task-workflow-close" class="btn secondary">Close</button>
      <button id="task-workflow-refresh-executions" class="btn secondary">Refresh Runtime</button>
      <button id="task-workflow-assign" class="btn secondary">Assign To Project</button>
      <button id="task-workflow-publish" class="btn secondary">Publish</button>
      <button id="task-workflow-save" class="btn">Save Draft</button>
    </div>
  `;
  el("task-workflow-close").addEventListener("click", closeSlidePanel);
  el("task-workflow-refresh-executions").addEventListener("click", () => ctx.withUiError(() => ctx.actions.loadTaskWorkflowExecutions(definition.id)));
  el("task-workflow-save").addEventListener("click", () => ctx.withUiError(ctx.actions.saveTaskWorkflowDefinition));
  el("task-workflow-submit-input-editor")?.addEventListener("click", () => ctx.withUiError(() => ctx.actions.submitTaskWorkflowUserInput(waitingExecution?.id, {
    inputId: "task-workflow-user-input-editor",
    workflowId: definition.id,
  })));
  bindWorkflowStateMapEditor();
  bindWorkflowNodeInspector();
  bindWorkflowEdgeInspector();
  bindTaskWorkflowEditorPreview(definition);
  panel.classList.add("open");
  overlay.classList.add("open");
}

export function renderTaskWorkflowWorkspaceView({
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
}) {
  const activeWorkflowId = project.activeTaskWorkflowDefinition?.id || "";
  const activeExecution = getLatestWorkflowExecution(activeWorkflowId);
  const currentTask = currentBranchTask(state);
  const waitingForUser = activeExecution?.status === "waiting" || taskRequiresWorkflowInput(currentTask);

  root.innerHTML = `
    <div class="mini-card">
      <div class="item-title">Task Lifecycle Runtime</div>
      <div class="hint" style="margin-top: 8px;">В этом разделе проект получает настраиваемый lifecycle задачи: узлы, ветвления, вызовы модели, MCP tools и ожидание user input.</div>
      <div class="kv-grid" style="margin-top: 12px;">
        <div class="kv-row"><div class="kv-label">Definitions</div><div class="kv-value">${workflows.length}</div></div>
        <div class="kv-row"><div class="kv-label">Active Workflow</div><div class="kv-value">${escapeHtml(project.activeTaskWorkflowDefinition?.name || "none")}</div></div>
        <div class="kv-row"><div class="kv-label">Runtime Status</div><div class="kv-value">${project.activeTaskWorkflowDefinition ? "configured" : "legacy"}</div></div>
      </div>
      <div class="row" style="margin-top: 10px;">
        <button id="task-workflow-create" class="btn">New Workflow</button>
      </div>
    </div>
    ${project.activeTaskWorkflowDefinition ? `
      <div class="mini-card">
        <div class="row space-between gap-sm">
          <div>
            <div class="item-title">Active Runtime Snapshot</div>
            <div class="item-meta">${escapeHtml(project.activeTaskWorkflowDefinition.name || "workflow")}</div>
          </div>
          <div class="mcp-server-meta">
            <span class="mcp-badge ${waitingForUser ? "write" : workflowExecutionBadgeClass(activeExecution)}">${escapeHtml(activeExecution?.status || (project.activeTaskWorkflowDefinition ? "idle" : "legacy"))}</span>
          </div>
        </div>
        <div class="kv-grid" style="margin-top: 10px;">
          <div class="kv-row"><div class="kv-label">Current Node</div><div class="kv-value">${escapeHtml(activeExecution?.currentNodeKey || "n/a")}</div></div>
          <div class="kv-row"><div class="kv-label">Waiting</div><div class="kv-value">${escapeHtml(activeExecution?.waitingReason || "no")}</div></div>
          <div class="kv-row"><div class="kv-label">Task Expected</div><div class="kv-value">${escapeHtml(currentTask?.expectedAction || "n/a")}</div></div>
          <div class="kv-row"><div class="kv-label">Task Stage</div><div class="kv-value">${escapeHtml(currentTask?.stage || "n/a")}</div></div>
        </div>
        <div class="hint" style="margin-top: 8px;">
          ${waitingForUser
            ? "Workflow ждёт ввод пользователя. Используй Submit Input, чтобы зафиксировать ввод и автоматически запустить continuation run."
            : "Runtime snapshot показывает последнее известное состояние активного lifecycle execution."}
        </div>
        ${waitingForUser && activeExecution ? `
          <textarea id="task-workflow-user-input" class="textarea" style="margin-top: 10px;" placeholder="Provide the missing input for the active workflow execution"></textarea>
        ` : ""}
        <div class="row" style="margin-top: 10px;">
          <button id="task-workflow-open-active" class="btn small secondary">Open Runtime</button>
          <button id="task-workflow-focus-composer" class="btn small secondary">Focus Composer</button>
          ${waitingForUser && activeExecution ? '<button id="task-workflow-submit-input" class="btn small">Submit Input</button>' : ""}
          ${currentTask ? '<button id="task-workflow-open-task" class="btn small secondary">Open Task</button>' : ""}
          ${currentTask ? `<button id="task-workflow-resume-task" class="btn small secondary"${currentTask.status === "done" || currentTask.status === "failed" ? " disabled" : ""}>Resume</button>` : ""}
        </div>
      </div>
    ` : ""}
    ${workflows.length ? workflows.map((definition) => {
      const isActive = definition.id === activeWorkflowId;
      const hasDraft = definition.status === "draft";
      return `
      <div class="mini-card">
        <div class="row space-between gap-sm">
          <div>
            <div class="item-title">${escapeHtml(definition.name || "Unnamed workflow")}</div>
            <div class="item-meta">${escapeHtml(definition.description || definition.slug || "No description")}</div>
          </div>
          <div class="mcp-server-meta">
            <span class="mcp-badge ${workflowBadgeClass(definition)}">${escapeHtml(workflowStatusLabel(definition))}</span>
          </div>
        </div>
        <div class="kv-grid" style="margin-top: 10px;">
          <div class="kv-row"><div class="kv-label">Slug</div><div class="kv-value">${escapeHtml(definition.slug || "n/a")}</div></div>
          <div class="kv-row"><div class="kv-label">Version</div><div class="kv-value">${definition.activeVersion?.versionNo || definition.currentVersionNo || 1}</div></div>
          <div class="kv-row"><div class="kv-label">Executions</div><div class="kv-value">${definition._count?.executions || 0}</div></div>
          <div class="kv-row"><div class="kv-label">Project Active</div><div class="kv-value">${isActive ? "yes" : "no"}</div></div>
        </div>
        <div class="row" style="margin-top: 8px; flex-wrap: wrap; gap: 4px;">
          <button class="btn secondary small" data-task-workflow-open="${escapeHtml(definition.id)}">Open</button>
          <button class="btn secondary small" data-task-workflow-assign="${escapeHtml(definition.id)}">Assign</button>
          ${hasDraft ? `<button class="btn secondary small" data-task-workflow-publish="${escapeHtml(definition.id)}">Publish</button>` : ""}
          ${!isActive ? `<button class="btn secondary small" data-task-workflow-delete="${escapeHtml(definition.id)}" data-task-workflow-name="${escapeHtml(definition.name || "this workflow")}">Delete</button>` : ""}
        </div>
      </div>
    `}).join("") : `
      <div class="mini-card">
        <div class="item-title">No lifecycle workflows yet</div>
        <div class="hint" style="margin-top: 8px;">Создай первый workflow и назначь его проекту, чтобы включить новый runtime слой.</div>
      </div>
    `}
  `;

  el("task-workflow-create")?.addEventListener("click", () => ctx.withUiError(ctx.actions.createTaskWorkflowDefinition));
  el("task-workflow-open-active")?.addEventListener("click", () => ctx.withUiError(() => ctx.actions.openTaskWorkflowEditor(activeWorkflowId)));
  el("task-workflow-focus-composer")?.addEventListener("click", () => ctx.withUiError(ctx.actions.focusComposer));
  el("task-workflow-submit-input")?.addEventListener("click", () => ctx.withUiError(() => ctx.actions.submitTaskWorkflowUserInput(activeExecution?.id, {
    workflowId: activeWorkflowId,
  })));
  el("task-workflow-open-task")?.addEventListener("click", () => {
    const task = currentBranchTask(state);
    if (task) {
      openSlidePanel("task-state-detail", task);
    }
  });
  el("task-workflow-resume-task")?.addEventListener("click", () => {
    const task = currentBranchTask(state);
    if (task) {
      ctx.withUiError(() => ctx.actions.resumeTask(task.id));
    }
  });
  root.querySelectorAll("[data-task-workflow-open]").forEach((node) => {
    node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.openTaskWorkflowEditor(node.dataset.taskWorkflowOpen)));
  });
  root.querySelectorAll("[data-task-workflow-assign]").forEach((node) => {
    node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.assignTaskWorkflowDefinition(node.dataset.taskWorkflowAssign)));
  });
  root.querySelectorAll("[data-task-workflow-publish]").forEach((node) => {
    node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.publishTaskWorkflowDefinition(node.dataset.taskWorkflowPublish)));
  });
  root.querySelectorAll("[data-task-workflow-delete]").forEach((node) => {
    node.addEventListener("click", () => openConfirmModal({
      title: "Delete Workflow",
      subtitle: node.dataset.taskWorkflowName,
      message: `Delete workflow "${node.dataset.taskWorkflowName}"? This cannot be undone.`,
      confirmLabel: "Delete",
      onSubmit: () => ctx.actions.deleteTaskWorkflowDefinition(node.dataset.taskWorkflowDelete),
    }));
  });
}
