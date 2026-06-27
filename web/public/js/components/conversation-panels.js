import { escapeHtml } from "../utils.js";

export function renderMessagesPanel({
  ctx,
  state,
  root,
  el,
  openSlidePanel,
  openConfirmModal,
  renderMessageCard,
}) {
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
  if (window.lucide) window.lucide.createIcons();

  const latestMessage = state.messages[state.messages.length - 1];
  const nextMessageKey = latestMessage ? `${latestMessage.id}:${state.messages.length}` : "";
  const shouldAutoScroll = !state.messagesView.initialized || state.messagesView.lastMessageKey !== nextMessageKey;

  state.messagesView.initialized = true;
  state.messagesView.lastMessageKey = nextMessageKey;

  root.querySelectorAll("[data-message-copy]").forEach((node) => {
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      const message = state.messages.find((item) => item.id === node.dataset.messageCopy);
      if (!message) return;
      navigator.clipboard.writeText(message.contentText || "").then(() => {
        node.classList.add("copied");
        setTimeout(() => node.classList.remove("copied"), 1500);
      });
    });
  });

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

export function renderTaskStatusPanel({
  state,
  el,
  currentBranchTask,
  taskStateBadges,
  runStatusClass,
  taskStageProgress,
  taskNeedsPlanConfirmation,
  workerPhaseLabel,
  progressByRun,
}) {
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

export function renderRunsPanel({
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
}) {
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
    stepsMarkup: "",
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
