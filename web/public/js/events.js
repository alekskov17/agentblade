export function bindEvents(ctx) {
  const { actions, el, renderer, state } = ctx;

  el("create-chat").addEventListener("click", () => ctx.withUiError(actions.createChat));
  el("create-branch").addEventListener("click", () => ctx.withUiError(actions.createBranch));
  el("send-message").addEventListener("click", () => ctx.withUiError(actions.sendMessage));
  el("create-run").addEventListener("click", () => ctx.withUiError(actions.createRun));
  el("open-mcp-adapters").addEventListener("click", () => renderer.openSlidePanel("mcp-adapters"));
  el("open-mcp-servers").addEventListener("click", () => renderer.openSlidePanel("mcp-servers"));
  el("slide-panel-close").addEventListener("click", renderer.closeSlidePanel);
  el("slide-panel-overlay").addEventListener("click", renderer.closeSlidePanel);
  el("modal-close").addEventListener("click", renderer.closeModal);
  el("modal-overlay").addEventListener("click", renderer.closeModal);
  document.querySelectorAll("[data-sidebar-view]").forEach((node) => {
    node.addEventListener("click", () => {
      state.sidebarView = node.dataset.sidebarView;
      renderer.renderWorkspacePanel();
    });
  });
  el("refresh-all").addEventListener("click", () => ctx.withUiError(ctx.bootstrap));
}
