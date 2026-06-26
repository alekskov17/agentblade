import { createApi } from "./api.js";
import { createActions } from "./actions.js";
import { bindEvents } from "./events.js";
import { createRenderer } from "./render.js";
import { apiBaseUrl, state } from "./state.js";

function el(id) {
  return document.getElementById(id);
}

const api = createApi(apiBaseUrl);

const ctx = {
  api,
  actions: null,
  bootstrap: null,
  el,
  renderer: null,
  state,
  withUiError,
};

ctx.renderer = createRenderer(ctx);
ctx.actions = createActions(ctx);
ctx.bootstrap = async () => {
  await ctx.actions.loadMcpAdapters();
  await ctx.actions.loadUserProfiles();
  await ctx.actions.loadProjects();
  await ctx.actions.refreshProjectScope();
  if (state.selectedChatId) {
    await ctx.actions.refreshChatScope();
  }
  if (state.selectedBranchId) {
    await ctx.actions.refreshBranchScope();
  }
  ctx.renderer.renderComposerStatus();
};

bindEvents(ctx);

async function withUiError(fn) {
  try {
    ctx.renderer.setBanner("");
    await fn();
  } catch (error) {
    ctx.renderer.setComposerState("idle");
    ctx.renderer.setBanner(error.message || "Unknown UI error");
  }
}

(async () => {
  await withUiError(ctx.bootstrap);
})();
