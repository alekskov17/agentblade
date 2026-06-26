import { escapeHtml } from "../utils.js";

export function renderProjectTabsView({
  ctx,
  state,
  root,
  el,
  renderTopbarTabs,
}) {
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

export function renderProjectDetailView({
  state,
  root,
  el,
  openSlidePanel,
  renderProjectDetailCard,
}) {
  const project = state.projects.find((item) => item.id === state.selectedProjectId);

  if (!project) {
    root.innerHTML = renderProjectDetailCard(null);
    el("current-project").textContent = "none";
    return;
  }

  el("current-project").textContent = project.name;
  root.innerHTML = renderProjectDetailCard(project);
  el("open-project-settings").addEventListener("click", () => openSlidePanel("project-settings"));
}

export function renderChatsView({
  ctx,
  state,
  root,
  openConfirmModal,
}) {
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
      <div class="row space-between gap-sm" style="align-items:flex-start;">
        <div style="min-width:0;">
          <div class="item-title">${escapeHtml(chat.title)}</div>
          <div class="item-meta">${chat.id}</div>
          <div class="item-meta">branches: ${chat.branches?.length ?? 0}</div>
        </div>
        <button class="icon-btn danger" data-chat-delete="${escapeHtml(chat.id)}" data-chat-title="${escapeHtml(chat.title)}" title="Удалить чат" style="flex-shrink:0;">✕</button>
      </div>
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

  root.querySelectorAll("[data-chat-delete]").forEach((node) => {
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      openConfirmModal({
        title: "Удалить чат",
        message: `Удалить чат "${node.dataset.chatTitle}"? Все ветки и сообщения будут удалены безвозвратно.`,
        confirmLabel: "Удалить",
        onSubmit: () => ctx.actions.deleteChat(node.dataset.chatDelete),
      });
    });
  });
}

export function renderBranchesView({
  ctx,
  state,
  root,
  openConfirmModal,
}) {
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
      <div class="row space-between gap-sm" style="align-items:flex-start;">
        <div class="item-title" style="min-width:0;">${escapeHtml(branch.title)}</div>
        <div class="row gap-sm" style="flex-shrink:0;">
          <button class="icon-btn" data-branch-rename="${branch.id}" title="Переименовать ветку">✎</button>
          <button class="icon-btn danger" data-branch-delete="${branch.id}" data-branch-title="${escapeHtml(branch.title)}" title="Удалить ветку">✕</button>
        </div>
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

  root.querySelectorAll("[data-branch-delete]").forEach((node) => {
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      openConfirmModal({
        title: "Удалить ветку",
        message: `Удалить ветку "${node.dataset.branchTitle}"? Все сообщения будут удалены безвозвратно.`,
        confirmLabel: "Удалить",
        onSubmit: () => ctx.actions.deleteBranch(node.dataset.branchDelete),
      });
    });
  });
}
