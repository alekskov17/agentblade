import { escapeHtml } from "./utils.js";
import { renderTopbarTabs } from "./components/topbar.js";
import { renderProjectDetailCard } from "./components/project-card.js";
import { renderTaskCard, renderTaskStepsMarkup } from "./components/task-card.js";
import { renderRunCard } from "./components/run-card.js";
import { renderMessageCard } from "./components/message-card.js";
import {
  renderBranchesView,
  renderChatsView,
  renderProjectDetailView,
  renderProjectTabsView,
} from "./components/project-navigation.js";
import { createModalController } from "./components/modal-controller.js";
import { createSlidePanelController } from "./components/slide-panel-controller.js";
import {
  renderTaskWorkflowEditorPanel,
  renderTaskWorkflowWorkspaceView,
} from "./components/task-workflow.js";
import { createTaskWorkflowController } from "./components/task-workflow-controller.js";
import {
  renderMessageDetailPanel,
  renderTaskDetailPanel,
  renderTaskStateDetailPanel,
} from "./components/task-panels.js";
import { renderWorkspacePanelView } from "./components/workspace-panel.js";
import {
  renderMessagesPanel,
  renderRunsPanel,
  renderTaskStatusPanel,
} from "./components/conversation-panels.js";
import { renderProjectSlidePanel } from "./components/project-panels.js";
import { renderMcpSlidePanel } from "./components/mcp-panels.js";
import { clearSlidePanelLayout } from "./components/slide-panel.js";
import {
  apiBaseUrl,
  canMarkTaskBlocked,
  canMarkTaskDone,
  canSendTaskBackToExecution,
  currentBranchTask,
  defaultTaskWorkflowStateMap,
  getMemoryFormModel,
  profileTemplates,
  profileToForm,
  progressByRun,
  runStatusClass,
  taskNeedsPlanConfirmation,
  taskStageProgress,
  taskStateBadges,
  validateTaskWorkflowDefinition,
  workerPhaseLabel,
} from "./state.js";

export function createRenderer(ctx) {
  const { state, el } = ctx;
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

    if (taskRequiresWorkflowInput(currentTask)) {
      node.innerHTML = '<span class="dot paused"></span><span>Lifecycle workflow ждёт ввод пользователя. Открой Lifecycle и отправь input прямо в waiting execution.</span>';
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

  const {
    bindTaskWorkflowEditorPreview,
    bindWorkflowEdgeInspector,
    bindWorkflowNodeInspector,
    bindWorkflowStateMapEditor,
    getLatestWorkflowExecution,
    getWorkflowEditorModel,
    jsonText,
    mountTaskWorkflowVisualBuilder,
    renderWorkflowExecutionSummary,
    taskRequiresWorkflowInput,
    unmountTaskWorkflowVisualBuilder,
    workflowBadgeClass,
    workflowExecutionBadgeClass,
    workflowStateMapStages,
    workflowStatusLabel,
  } = createTaskWorkflowController({
    ctx,
    state,
    el,
    defaultTaskWorkflowStateMap,
    validateTaskWorkflowDefinition,
  });

  function renderSlidePanel() {
    const panel = el("slide-panel");
    const overlay = el("slide-panel-overlay");
    const title = el("slide-panel-title");
    const subtitle = el("slide-panel-subtitle");
    const body = el("slide-panel-body");
    const foot = el("slide-panel-foot");
    const project = state.projects.find((item) => item.id === state.selectedProjectId);

    if (!state.slidePanel.open || !project) {
      unmountTaskWorkflowVisualBuilder();
      clearSlidePanelLayout({ panel, overlay, body, foot });
      return;
    }

    if (renderProjectSlidePanel({
      ctx,
      state,
      project,
      titleNode: title,
      subtitleNode: subtitle,
      bodyNode: body,
      footNode: foot,
      openSlidePanel,
      closeSlidePanel,
      setBanner,
      el,
      getMemoryFormModel,
      profileTemplates,
      profileToForm,
    })) {
      unmountTaskWorkflowVisualBuilder();
      panel.classList.add("open");
      overlay.classList.add("open");
      return;
    }

    if (state.slidePanel.kind === "task-workflow-editor") {
      const payload = state.slidePanel.payload || {};
      if (payload.loading) {
        title.textContent = "Task Lifecycle Editor";
        subtitle.textContent = project.name;
        body.innerHTML = `
          <div class="mini-card">
            <div class="item-title">Loading workflow</div>
            <div class="hint" style="margin-top: 4px;">Загружаем definition и runtime state для lifecycle editor.</div>
          </div>
        `;
        foot.innerHTML = '<div class="row"><button id="task-workflow-close" class="btn secondary">Close</button></div>';
        el("task-workflow-close").addEventListener("click", closeSlidePanel);
        panel.classList.add("open");
        overlay.classList.add("open");
        return;
      }
      const definition = state.taskWorkflows.find((item) => item.id === payload.workflowId) || null;
      if (!definition) {
        title.textContent = "Task Lifecycle";
        subtitle.textContent = project.name;
        body.innerHTML = '<div class="empty">Workflow not found.</div>';
        foot.innerHTML = '<div class="row"><button id="task-workflow-close" class="btn secondary">Close</button></div>';
        el("task-workflow-close").addEventListener("click", closeSlidePanel);
        panel.classList.add("open");
        overlay.classList.add("open");
        return;
      }

      const model = getWorkflowEditorModel(definition);
      const executions = state.taskWorkflowExecutions[definition.id] || [];
      const waitingExecution = executions.find((item) => item.status === "waiting") || null;
      renderTaskWorkflowEditorPanel({
        project,
        definition,
        model,
        executions,
        waitingExecution,
        titleNode: title,
        subtitleNode: subtitle,
        bodyNode: body,
        footNode: foot,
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
      });
      mountTaskWorkflowVisualBuilder();
      return;
    }

    unmountTaskWorkflowVisualBuilder();

    if (renderMcpSlidePanel({
      apiBaseUrl,
      ctx,
      state,
      project,
      titleNode: title,
      subtitleNode: subtitle,
      bodyNode: body,
      footNode: foot,
      openSlidePanel,
      closeSlidePanel,
      openConfirmModal,
      el,
    })) {
      panel.classList.add("open");
      overlay.classList.add("open");
      return;
    }

    if (state.slidePanel.kind === "task-detail") {
      const run = state.slidePanel.payload;
      if (!run) {
        closeSlidePanel();
        return;
      }
      renderTaskDetailPanel({
        run,
        titleNode: title,
        subtitleNode: subtitle,
        bodyNode: body,
        footNode: foot,
        el,
        closeSlidePanel,
        taskStateBadges,
        workerPhaseLabel,
      });
    }

    if (state.slidePanel.kind === "task-state-detail") {
      const task = state.slidePanel.payload;
      if (!task) {
        closeSlidePanel();
        return;
      }
      const latestTaskRun = state.runs.find((item) => item.taskId === task.id) || null;
      renderTaskStateDetailPanel({
        task,
        latestTaskRun,
        titleNode: title,
        subtitleNode: subtitle,
        bodyNode: body,
        footNode: foot,
        el,
        closeSlidePanel,
        renderTaskStepsMarkup,
        taskStateBadges,
        taskNeedsPlanConfirmation,
        canSendTaskBackToExecution,
        canMarkTaskBlocked,
        canMarkTaskDone,
        ctx,
      });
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
      renderMessageDetailPanel({
        message,
        titleNode: title,
        subtitleNode: subtitle,
        bodyNode: body,
        footNode: foot,
        el,
        closeSlidePanel,
      });
    }

    panel.classList.add("open");
    overlay.classList.add("open");
  }

  const {
    closeModal,
    openBranchCreateModal,
    openBranchRenameModal,
    openChatCreateModal,
    openConfirmModal,
    openProjectModal,
  } = createModalController({
    el,
    runUiTask,
  });

  const {
    closeSlidePanel,
    openSlidePanel,
  } = createSlidePanelController({
    state,
    el,
    renderSlidePanel,
  });

  function renderProjectTabs() {
    const root = el("project-tabs");
    renderProjectTabsView({
      ctx,
      state,
      root,
      el,
      renderTopbarTabs,
    });
  }

  function renderProjectDetail() {
    const root = el("project-detail");
    renderProjectDetailView({
      state,
      root,
      el,
      openSlidePanel,
      renderProjectDetailCard,
    });
  }

  function renderWorkspacePanel() {
    const root = el("workspace-panel");
    renderWorkspacePanelView({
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
    });
  }

  function renderChats() {
    const root = el("chats");
    renderChatsView({
      ctx,
      state,
      root,
      openConfirmModal,
    });
  }

  function renderBranches() {
    const root = el("branches");
    renderBranchesView({
      ctx,
      state,
      root,
      openConfirmModal,
    });
  }

  function renderMessages() {
    const root = el("messages");
    renderMessagesPanel({
      ctx,
      state,
      root,
      el,
      openSlidePanel,
      openConfirmModal,
      renderMessageCard,
    });
  }

  function renderRuns() {
    const root = el("runs");
    renderRunsPanel({
      ctx,
      state,
      root,
      openSlidePanel,
      renderTaskStatus,
      currentBranchTask,
      renderTaskCard,
      taskStateBadges,
      taskNeedsPlanConfirmation,
      canMarkTaskDone,
      canMarkTaskBlocked,
      canSendTaskBackToExecution,
      renderTaskStepsMarkup,
      renderRunCard,
      runStatusClass,
      workerPhaseLabel,
    });
  }

  function renderTaskStatus() {
    renderTaskStatusPanel({
      state,
      el,
      currentBranchTask,
      taskStateBadges,
      runStatusClass,
      taskStageProgress,
      taskNeedsPlanConfirmation,
      workerPhaseLabel,
      progressByRun,
    });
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
