const http = require("http");

const port = 3000;
const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000/api";

const html = `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Agent Control Room</title>
    <style>
      :root {
        --bg: #efe5d8;
        --panel: rgba(255, 251, 244, 0.84);
        --panel-strong: #fffaf2;
        --panel-soft: #f7f1e7;
        --line: #d8ccba;
        --line-strong: #c7b69f;
        --ink: #1f1a16;
        --muted: #70675d;
        --accent: #ad562f;
        --accent-dark: #894322;
        --sage: #657256;
        --danger: #8b3630;
        --shadow: 0 18px 48px rgba(52, 34, 17, 0.12);
      }

      * {
        box-sizing: border-box;
      }

      html,
      body {
        margin: 0;
        height: 100%;
        min-height: 100%;
      }

      body {
        font-family: "Georgia", "Times New Roman", serif;
        color: var(--ink);
        overflow: hidden;
        background:
          radial-gradient(circle at top left, rgba(173, 86, 47, 0.18), transparent 22%),
          radial-gradient(circle at top right, rgba(101, 114, 86, 0.12), transparent 18%),
          linear-gradient(180deg, #ebdfd0 0%, #f5eee4 42%, #eee2d2 100%);
      }

      .app-shell {
        height: 100vh;
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
      }

      .topbar {
        position: sticky;
        top: 0;
        z-index: 20;
        padding: 9px 12px 7px;
        border-bottom: 1px solid rgba(113, 92, 66, 0.16);
        background: rgba(245, 238, 228, 0.82);
        backdrop-filter: blur(16px);
      }

      .brand-block h1 {
        margin: 0;
        font-size: 20px;
        letter-spacing: 0.03em;
      }

      .meta {
        color: var(--muted);
        font-size: 12px;
        line-height: 1.5;
      }

      .tabs {
        display: flex;
        gap: 5px;
        overflow-x: auto;
        padding-bottom: 2px;
      }

      .tab {
        border: 1px solid var(--line);
        background: rgba(255, 252, 247, 0.78);
        border-radius: 12px 12px 8px 8px;
        padding: 6px 10px;
        min-width: 120px;
        cursor: pointer;
        flex: 0 0 auto;
        transition: transform 120ms ease, border-color 120ms ease, background 120ms ease;
      }

      .tab:hover {
        transform: translateY(-1px);
        border-color: var(--accent);
      }

      .tab.active {
        background: linear-gradient(180deg, #fff8ef 0%, #fff1e1 100%);
        border-color: var(--accent);
        box-shadow: var(--shadow);
      }

      .tab-title {
        font-size: 14px;
        margin: 0;
      }

      .tab-add {
        min-width: auto;
        width: 34px;
        display: grid;
        place-items: center;
        font-size: 22px;
        line-height: 1;
        padding: 4px;
      }

      .workspace {
        height: 100%;
        min-height: 0;
        display: grid;
        grid-template-columns: 320px minmax(0, 1fr) 340px;
        overflow: hidden;
      }

      .sidebar,
      .chat-column,
      .status-column {
        height: 100%;
        min-height: 0;
      }

      .sidebar,
      .status-column {
        background: var(--panel);
        backdrop-filter: blur(14px);
        overflow: auto;
      }

      .sidebar {
        border-right: 1px solid var(--line);
      }

      .status-column {
        border-left: 1px solid var(--line);
      }

      .chat-column {
        display: grid;
        grid-template-rows: auto minmax(0, 1fr) auto;
        min-height: 0;
        background: linear-gradient(180deg, rgba(255, 251, 244, 0.52) 0%, rgba(251, 247, 240, 0.88) 100%);
      }

      .section {
        padding: 10px 9px;
        border-bottom: 1px solid var(--line);
      }

      .section:last-child {
        border-bottom: 0;
      }

      .section-title {
        margin: 0 0 6px;
        font-size: 12px;
        font-weight: bold;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--muted);
      }

      .stack {
        display: grid;
        gap: 5px;
      }

      .card {
        border: 1px solid var(--line);
        background: var(--panel-strong);
        border-radius: 12px;
        padding: 7px;
        box-shadow: var(--shadow);
      }

      .mini-card {
        border: 1px solid var(--line);
        background: rgba(255, 251, 244, 0.92);
        border-radius: 10px;
        padding: 6px 7px;
      }

      .subnav {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 4px;
      }

      .subtab {
        border: 1px solid var(--line);
        background: rgba(255, 251, 244, 0.86);
        border-radius: 8px;
        padding: 5px 4px;
        font: inherit;
        font-size: 12px;
        color: var(--muted);
        cursor: pointer;
      }

      .subtab.active {
        border-color: var(--accent);
        color: var(--ink);
        background: #fff3e5;
      }

      .item {
        border: 1px solid var(--line);
        background: rgba(255, 251, 244, 0.92);
        border-radius: 10px;
        padding: 6px 7px;
        cursor: pointer;
        transition: transform 120ms ease, border-color 120ms ease, background 120ms ease;
      }

      .item:hover {
        transform: translateY(-1px);
        border-color: var(--accent);
      }

      .item.active {
        border-color: var(--accent);
        background: #fff3e5;
      }

      .item-title {
        margin: 0 0 2px;
        font-size: 14px;
      }

      .item-meta,
      .subtle,
      .hint,
      .empty {
        font-size: 12px;
        color: var(--muted);
        line-height: 1.5;
      }

      .field,
      .select,
      .textarea {
        width: 100%;
        border: 1px solid var(--line);
        border-radius: 8px;
        padding: 6px 7px;
        font: inherit;
        color: var(--ink);
        background: #fffdf9;
      }

      .textarea {
        min-height: 72px;
        resize: vertical;
      }

      .form-grid {
        display: grid;
        gap: 5px;
      }

      .row {
        display: flex;
        gap: 5px;
        flex-wrap: wrap;
      }

      .btn {
        border: 0;
        border-radius: 8px;
        padding: 6px 9px;
        font: inherit;
        cursor: pointer;
        background: var(--accent);
        color: #fff;
        transition: transform 120ms ease, background 120ms ease;
      }

      .btn:hover {
        transform: translateY(-1px);
        background: var(--accent-dark);
      }

      .btn.secondary {
        background: #e6dacb;
        color: var(--ink);
      }

      .btn.secondary:hover {
        background: #d8c8b4;
      }

      .hero {
        padding: 12px 14px 9px;
        border-bottom: 1px solid var(--line);
      }

      .hero h2 {
        margin: 0 0 3px;
        font-size: 22px;
      }

      .hero-row {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        margin-top: 7px;
      }

      .pill {
        border: 1px solid var(--line);
        background: rgba(255, 255, 255, 0.64);
        border-radius: 999px;
        padding: 4px 8px;
        font-size: 12px;
        color: var(--muted);
      }

      .messages {
        min-height: 0;
        overflow: auto;
        padding: 12px 14px;
        display: grid;
        gap: 7px;
      }

      .message {
        max-width: 78%;
        padding: 7px 8px;
        border-radius: 12px;
        border: 1px solid var(--line);
        line-height: 1.55;
        white-space: pre-wrap;
        box-shadow: var(--shadow);
      }

      .message.user {
        margin-left: auto;
        background: #fff2e4;
        border-color: #ebb994;
      }

      .message.assistant {
        margin-right: auto;
        background: #f8f5ee;
      }

      .message.system {
        margin-right: auto;
        background: #f2ebdf;
        border-style: dashed;
      }

      .message-meta {
        margin-top: 4px;
        font-size: 12px;
        color: var(--muted);
      }

      .message-actions {
        display: flex;
        gap: 4px;
        margin-top: 6px;
      }

      .icon-btn {
        border: 1px solid var(--line);
        background: rgba(255, 251, 244, 0.9);
        color: var(--ink);
        border-radius: 999px;
        padding: 3px 7px;
        font: inherit;
        font-size: 11px;
        cursor: pointer;
      }

      .icon-btn:hover {
        border-color: var(--accent);
      }

      .composer {
        position: sticky;
        bottom: 0;
        z-index: 5;
        padding: 9px 12px 11px;
        border-top: 1px solid var(--line);
        background: rgba(255, 251, 244, 0.92);
      }

      .composer-grid {
        display: block;
      }

      .banner {
        display: none;
        margin-bottom: 6px;
        padding: 6px 7px;
        border-radius: 8px;
        font-size: 14px;
      }

      .banner.error {
        display: block;
        background: #f7e2dd;
        border: 1px solid #ddb0a3;
        color: #7a2d20;
      }

      .banner.success {
        display: block;
        background: #e7f0e2;
        border: 1px solid #b7c9aa;
        color: #405535;
      }

      .composer-status {
        display: flex;
        align-items: center;
        gap: 6px;
        min-height: 18px;
        font-size: 12px;
        color: var(--muted);
      }

      .status-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 5px;
      }

      .status-label {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 12px;
        color: var(--muted);
      }

      .dot {
        width: 10px;
        height: 10px;
        border-radius: 999px;
        background: var(--sage);
      }

      .dot.running,
      .status-chip.running {
        background: var(--accent);
      }

      .dot.failed,
      .status-chip.failed {
        background: var(--danger);
      }

      .status-chip {
        width: 10px;
        height: 10px;
        border-radius: 999px;
        background: var(--sage);
      }

      .progress-shell {
        height: 8px;
        border-radius: 999px;
        overflow: hidden;
        background: #eadfce;
      }

      .progress-bar {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, var(--accent) 0%, #d88658 100%);
        transition: width 180ms ease;
      }

      .run {
        border: 1px solid var(--line);
        border-radius: 10px;
        padding: 7px;
        background: rgba(255, 251, 244, 0.92);
      }

      .run-title {
        margin: 0 0 3px;
        font-size: 14px;
      }

      .run-meta {
        font-size: 12px;
        color: var(--muted);
        line-height: 1.5;
      }

      .kv-grid {
        display: grid;
        gap: 5px;
      }

      .kv-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        border-bottom: 1px dashed rgba(112, 103, 93, 0.2);
        padding-bottom: 4px;
      }

      .kv-row:last-child {
        border-bottom: 0;
        padding-bottom: 0;
      }

      .kv-label {
        font-size: 12px;
        color: var(--muted);
      }

      .kv-value {
        font-size: 12px;
        color: var(--ink);
        text-align: right;
      }

      .file-tree {
        display: grid;
        gap: 2px;
      }

      .file-node {
        display: grid;
        gap: 2px;
      }

      .tree-row {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        padding: 1px 0;
        cursor: pointer;
      }

      .tree-toggle {
        width: 10px;
        flex: 0 0 10px;
        text-align: center;
        color: var(--muted);
        font-size: 10px;
      }

      .tree-name {
        font-size: 13px;
        color: var(--ink);
        white-space: nowrap;
      }

      .tree-type {
        font-size: 11px;
        color: var(--muted);
      }

      .tree-children {
        margin-left: 12px;
        padding-left: 8px;
        border-left: 1px solid rgba(112, 103, 93, 0.22);
      }

      .link-btn {
        border: 0;
        padding: 0;
        background: transparent;
        color: var(--accent);
        font: inherit;
        cursor: pointer;
        text-align: left;
      }

      .slide-panel-overlay {
        position: fixed;
        inset: 0;
        background: rgba(34, 25, 18, 0.28);
        opacity: 0;
        pointer-events: none;
        transition: opacity 140ms ease;
        z-index: 60;
      }

      .slide-panel-overlay.open {
        opacity: 1;
        pointer-events: auto;
      }

      .slide-panel {
        position: fixed;
        top: 0;
        right: 0;
        width: min(80vw, 1200px);
        height: 100vh;
        background: #fbf6ee;
        border-left: 1px solid var(--line);
        box-shadow: -18px 0 48px rgba(52, 34, 17, 0.16);
        transform: translateX(100%);
        transition: transform 180ms ease;
        z-index: 70;
        display: grid;
        grid-template-rows: auto 1fr auto;
      }

      .slide-panel.open {
        transform: translateX(0);
      }

      .slide-panel-head {
        padding: 10px 12px;
        border-bottom: 1px solid var(--line);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .slide-panel-title {
        margin: 0;
        font-size: 18px;
      }

      .slide-panel-body {
        padding: 10px 12px;
        overflow: auto;
        display: grid;
        gap: 8px;
      }

      .slide-panel-foot {
        padding: 10px 12px;
        border-top: 1px solid var(--line);
        display: flex;
        justify-content: space-between;
        gap: 8px;
      }

      .panel-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }

      .panel-grid .textarea {
        min-height: 220px;
        font-family: "SFMono-Regular", "Menlo", monospace;
        font-size: 12px;
      }

      .preview-box {
        border: 1px solid var(--line);
        border-radius: 8px;
        background: rgba(255, 251, 244, 0.7);
        padding: 8px;
        white-space: pre-wrap;
        overflow: auto;
        font-family: "SFMono-Regular", "Menlo", monospace;
        font-size: 12px;
        line-height: 1.5;
      }

      @media (max-width: 1280px) {
        .workspace {
          grid-template-columns: 280px minmax(0, 1fr);
        }

        .status-column {
          display: none;
        }
      }

      @media (max-width: 960px) {
        .workspace {
          grid-template-columns: 1fr;
        }

        .sidebar {
          border-right: 0;
          border-bottom: 1px solid var(--line);
        }

        .composer-grid {
          grid-template-columns: 1fr;
        }

        .message {
          max-width: 100%;
        }

        .slide-panel {
          width: 100vw;
        }

        .panel-grid {
          grid-template-columns: 1fr;
        }
      }
    </style>
  </head>
  <body>
    <div class="app-shell">
      <header class="topbar">
        <div class="brand-block">
          <h1>Agent Control Room</h1>
          <div class="meta">API: <span id="api-base"></span></div>
        </div>
        <div id="project-tabs" class="tabs"></div>
      </header>

      <div class="workspace">
        <aside class="sidebar">
          <section class="section">
            <div class="section-title">Project Setup</div>
            <div id="project-detail" class="card subtle">Выбери проект или создай новый через вкладку +.</div>
          </section>

          <section class="section">
            <div class="section-title">Project Workspace</div>
            <div id="sidebar-subnav" class="subnav">
              <button class="subtab active" data-sidebar-view="files">Files</button>
              <button class="subtab" data-sidebar-view="memory">Memory</button>
              <button class="subtab" data-sidebar-view="settings">Settings</button>
              <button class="subtab" data-sidebar-view="tasks">Tasks</button>
            </div>
            <div id="workspace-panel" class="stack" style="margin-top: 12px;"></div>
          </section>

          <section class="section">
            <div class="section-title">Chats</div>
            <div class="form-grid" style="margin-bottom: 12px;">
              <input id="chat-title" class="field" placeholder="New chat title" />
              <button id="create-chat" class="btn secondary">Create Chat</button>
            </div>
            <div id="chats" class="stack"></div>
          </section>

          <section class="section">
            <div class="section-title">Branches</div>
            <div class="form-grid" style="margin-bottom: 12px;">
              <input id="branch-title" class="field" placeholder="New branch title" />
              <button id="create-branch" class="btn secondary">Create Branch</button>
            </div>
            <div id="branches" class="stack"></div>
          </section>
        </aside>

        <main class="chat-column">
          <section class="hero">
            <div id="banner" class="banner"></div>
            <h2 id="hero-title">Project Chat</h2>
            <div id="hero-subtitle" class="subtle">Выбери проект, затем чат и ветку.</div>
            <div class="hero-row">
              <div class="pill">Project: <span id="current-project">none</span></div>
              <div class="pill">Chat: <span id="current-chat">none</span></div>
              <div class="pill">Branch: <span id="current-branch">none</span></div>
            </div>
          </section>

          <section id="messages" class="messages"></section>

          <section class="composer">
            <div class="composer-grid">
              <div class="form-grid">
                <div id="composer-status" class="composer-status"></div>
                <textarea id="message-input" class="textarea" placeholder="Напиши сообщение в текущую ветку проекта"></textarea>
                <div class="row">
                  <button id="send-message" class="btn">Send To Agent</button>
                  <button id="create-run" class="btn secondary">Run Again</button>
                  <button id="refresh-all" class="btn secondary">Refresh</button>
                </div>
              </div>
            </div>
          </section>
        </main>

        <aside class="status-column">
          <section class="section">
            <div class="section-title">Current Task</div>
            <div class="card">
              <div class="status-head">
                <div>
                  <div class="item-title" id="task-title">No active run</div>
                  <div class="item-meta" id="task-subtitle">Запусти run для текущей ветки проекта.</div>
                </div>
                <div class="status-label"><span id="task-dot" class="dot"></span><span id="task-status">idle</span></div>
              </div>
              <div style="margin-top: 14px;" class="progress-shell">
                <div id="task-progress" class="progress-bar"></div>
              </div>
              <div class="hint" id="task-hint" style="margin-top: 12px;">Ожидание новой задачи.</div>
            </div>
          </section>

          <section class="section">
            <div class="section-title">Execution Timeline</div>
            <div id="runs" class="stack"></div>
          </section>
        </aside>
      </div>

      <div id="slide-panel-overlay" class="slide-panel-overlay"></div>
      <aside id="slide-panel" class="slide-panel">
        <div class="slide-panel-head">
          <div>
            <h3 id="slide-panel-title" class="slide-panel-title">Panel</h3>
            <div id="slide-panel-subtitle" class="meta"></div>
          </div>
          <button id="slide-panel-close" class="btn secondary">Close</button>
        </div>
        <div id="slide-panel-body" class="slide-panel-body"></div>
        <div id="slide-panel-foot" class="slide-panel-foot"></div>
      </aside>
    </div>

    <script>
      const apiBaseUrl = ${JSON.stringify(apiBaseUrl)};
      const state = {
        projects: [],
        chats: [],
        branches: [],
        messages: [],
        runs: [],
        workspaceTree: null,
        selectedProjectId: null,
        selectedChatId: null,
        selectedBranchId: null,
        sidebarView: "files",
        messagesView: {
          initialized: false,
          lastMessageKey: "",
        },
        composerState: {
          mode: "idle",
          text: "",
        },
        slidePanel: {
          open: false,
          kind: null,
          payload: null,
        }
      };
      let branchPollTimer = null;

      const el = (id) => document.getElementById(id);
      el("api-base").textContent = apiBaseUrl;

      function setBanner(message = "", type = "error") {
        const node = el("banner");
        if (!message) {
          node.className = "banner";
          node.textContent = "";
          return;
        }

        node.className = \`banner \${type}\`;
        node.textContent = message;
      }

      function escapeHtml(value) {
        return String(value)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }

      function pickExistingOrFirst(items, selectedId) {
        if (!items.length) {
          return null;
        }

        return items.some((item) => item.id === selectedId) ? selectedId : items[0].id;
      }

      function restartBranchPolling() {
        if (branchPollTimer) {
          clearInterval(branchPollTimer);
          branchPollTimer = null;
        }

        if (!state.selectedBranchId) {
          return;
        }

        branchPollTimer = setInterval(() => {
          refreshBranchScope({ silent: true }).catch((error) => {
            setBanner(error.message || "Polling failed");
          });
        }, 1200);
      }

      function runStatusClass(status) {
        if (status === "running" || status === "queued") {
          return "running";
        }

        if (status === "failed") {
          return "failed";
        }

        return "";
      }

      function progressByStatus(status) {
        if (status === "queued") {
          return 24;
        }

        if (status === "running") {
          return 68;
        }

        if (status === "completed") {
          return 100;
        }

        if (status === "failed") {
          return 100;
        }

        return 0;
      }

      function setComposerState(mode, text = "") {
        state.composerState.mode = mode;
        state.composerState.text = text;
        renderComposerStatus();
      }

      function renderComposerStatus() {
        const node = el("composer-status");
        const currentRun = state.runs[0] || null;

        if (state.composerState.mode !== "idle") {
          node.innerHTML = '<span class="dot ' + (state.composerState.mode === "running" ? 'running' : '') + '"></span><span>' + escapeHtml(state.composerState.text) + '</span>';
          return;
        }

        if (currentRun && (currentRun.status === "queued" || currentRun.status === "running")) {
          const text = currentRun.status === "queued"
            ? "Сообщение отправлено. Задача стоит в очереди."
            : "Агент сейчас обрабатывает сообщение.";
          node.innerHTML = '<span class="dot running"></span><span>' + escapeHtml(text) + '</span>';
          return;
        }

        node.innerHTML = '<span>Сообщение будет сразу отправлено агенту и запустит run.</span>';
      }

      function readText(id) {
        return el(id).value.trim();
      }

      function arrayToLineText(value) {
        if (!Array.isArray(value)) {
          return "";
        }

        return value.map((item) => {
          if (typeof item === "string") {
            return item;
          }

          if (item && typeof item === "object") {
            return item.title || item.text || item.value || JSON.stringify(item);
          }

          return String(item ?? "");
        }).filter(Boolean).join("\\n");
      }

      function parseLineText(value) {
        return String(value || "")
          .split("\\n")
          .map((item) => item.trim())
          .filter(Boolean);
      }

      function getMemoryFormModel(memory) {
        const profile = memory.profileJson || {};
        const preferences = memory.preferencesJson || {};

        return {
          projectBrief: profile.projectBrief || profile.summary || profile.projectSummary || "",
          promptNotes: profile.promptNotes || profile.contextNotes || "",
          workingRules: preferences.workingRules || preferences.rules || "",
          responseStyle: preferences.responseStyle || preferences.outputStyle || "",
          decisionsText: arrayToLineText(memory.projectDecisionsJson || []),
          knowledgeText: arrayToLineText(memory.knowledgeJson || []),
        };
      }

      function closeSlidePanel() {
        state.slidePanel.open = false;
        state.slidePanel.kind = null;
        state.slidePanel.payload = null;
        el("slide-panel").classList.remove("open");
        el("slide-panel-overlay").classList.remove("open");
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
          panel.classList.remove("open");
          overlay.classList.remove("open");
          body.innerHTML = "";
          foot.innerHTML = "";
          return;
        }

        if (state.slidePanel.kind === "memory-settings") {
          const memory = project.projectMemory || {};
          const memoryForm = getMemoryFormModel(memory);
          title.textContent = "Project Memory Settings";
          subtitle.textContent = project.name;
          body.innerHTML = \`
            <div class="mini-card">
              <div class="item-title">Memory Control</div>
              <div class="hint" style="margin-top: 4px;">Пользователь редактирует память в удобном текстовом формате, а внутри проекта данные сохраняются структурно.</div>
            </div>
            <div class="panel-grid">
              <div class="form-grid">
                <div class="section-title">Project Brief</div>
                <textarea id="memory-project-brief" class="textarea" placeholder="Кратко опиши проект, цель и контекст для агента">\${escapeHtml(memoryForm.projectBrief)}</textarea>
              </div>
              <div class="form-grid">
                <div class="section-title">Prompt Notes</div>
                <textarea id="memory-prompt-notes" class="textarea" placeholder="Что агент должен помнить постоянно: ограничения, архитектура, важные вводные">\${escapeHtml(memoryForm.promptNotes)}</textarea>
              </div>
              <div class="form-grid">
                <div class="section-title">Working Rules</div>
                <textarea id="memory-working-rules" class="textarea" placeholder="Правила работы агента по проекту">\${escapeHtml(memoryForm.workingRules)}</textarea>
              </div>
              <div class="form-grid">
                <div class="section-title">Response Style</div>
                <textarea id="memory-response-style" class="textarea" placeholder="Предпочтительный стиль ответов, формат, подача">\${escapeHtml(memoryForm.responseStyle)}</textarea>
              </div>
              <div class="form-grid">
                <div class="section-title">Key Decisions</div>
                <textarea id="memory-decisions-text" class="textarea" placeholder="Одна строка = одно важное решение проекта">\${escapeHtml(memoryForm.decisionsText)}</textarea>
              </div>
              <div class="form-grid">
                <div class="section-title">Project Knowledge</div>
                <textarea id="memory-knowledge-text" class="textarea" placeholder="Одна строка = один важный факт или знание о проекте">\${escapeHtml(memoryForm.knowledgeText)}</textarea>
              </div>
            </div>
          \`;
          foot.innerHTML = \`
            <div class="hint">Version: \${memory.version || 0}</div>
            <div class="row">
              <button id="memory-cancel" class="btn secondary">Cancel</button>
              <button id="memory-save" class="btn">Save Memory</button>
            </div>
          \`;
          el("memory-cancel").addEventListener("click", closeSlidePanel);
          el("memory-save").addEventListener("click", () => withUiError(saveProjectMemory));
        }

        if (state.slidePanel.kind === "project-settings") {
          const apiSettings = project.projectMemory?.preferencesJson?.apiSettings || {};
          title.textContent = "Project Settings";
          subtitle.textContent = project.name;
          body.innerHTML = '<div class="mini-card">'
            + '<div class="item-title">Connection Settings</div>'
            + '<div class="panel-grid" style="margin-top: 8px;">'
            + '<div class="form-grid">'
            + '<div class="section-title">Model</div>'
            + '<select id="project-default-model" class="select">'
            + '<option value="gpt-4.1-mini"' + (project.defaultModel === "gpt-4.1-mini" ? ' selected' : '') + '>gpt-4.1-mini</option>'
            + '<option value="gpt-4.1"' + (project.defaultModel === "gpt-4.1" ? ' selected' : '') + '>gpt-4.1</option>'
            + '<option value="gpt-4o-mini"' + (project.defaultModel === "gpt-4o-mini" ? ' selected' : '') + '>gpt-4o-mini</option>'
            + '<option value="gpt-4o"' + (project.defaultModel === "gpt-4o" ? ' selected' : '') + '>gpt-4o</option>'
            + '<option value="o4-mini"' + (project.defaultModel === "o4-mini" ? ' selected' : '') + '>o4-mini</option>'
            + '</select>'
            + '</div>'
            + '<div class="form-grid">'
            + '<div class="section-title">API Provider</div>'
            + '<select id="project-api-provider" class="select">'
            + '<option value="openai"' + ((apiSettings.provider || "openai") === "openai" ? ' selected' : '') + '>OpenAI</option>'
            + '<option value="openrouter"' + (apiSettings.provider === "openrouter" ? ' selected' : '') + '>OpenRouter</option>'
            + '<option value="anthropic"' + (apiSettings.provider === "anthropic" ? ' selected' : '') + '>Anthropic</option>'
            + '<option value="custom"' + (apiSettings.provider === "custom" ? ' selected' : '') + '>Custom</option>'
            + '</select>'
            + '</div>'
            + '<div class="form-grid" style="grid-column: 1 / -1;">'
            + '<div class="section-title">API Key</div>'
            + '<input id="project-api-key" class="field" type="password" placeholder="sk-..." value="' + escapeHtml(apiSettings.apiKey || "") + '" />'
            + '<div class="hint">Ключ сохраняется во внутренних настройках проекта. На этом этапе он хранится без отдельного шифрования.</div>'
            + '</div>'
            + '</div>'
            + '</div>'
            + '<div class="mini-card">'
            + '<div class="item-title">Project Overview</div>'
            + '<div class="kv-grid" style="margin-top: 8px;">'
            + '<div class="kv-row"><div class="kv-label">Name</div><div class="kv-value">' + escapeHtml(project.name) + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Slug</div><div class="kv-value">' + escapeHtml(project.slug) + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Policy</div><div class="kv-value">' + escapeHtml(project.policyMode) + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Context</div><div class="kv-value">' + escapeHtml(project.defaultContextStrategy) + '</div></div>'
            + '</div>'
            + '</div>';
          foot.innerHTML = '<div class="hint">Project model + API connection settings.</div>'
            + '<div class="row"><button id="project-settings-close" class="btn secondary">Close</button><button id="project-settings-save" class="btn">Save Settings</button></div>';
          el("project-settings-close").addEventListener("click", closeSlidePanel);
          el("project-settings-save").addEventListener("click", () => withUiError(saveProjectSettings));
        }

        if (state.slidePanel.kind === "task-detail") {
          const run = state.slidePanel.payload;
          if (!run) {
            closeSlidePanel();
            return;
          }

          title.textContent = "Task Detail";
          subtitle.textContent = "Run " + run.id.slice(0, 8);
          body.innerHTML = '<div class="panel-grid">'
            + '<div class="mini-card"><div class="item-title">Run State</div>'
            + '<div class="kv-grid" style="margin-top: 8px;">'
            + '<div class="kv-row"><div class="kv-label">Status</div><div class="kv-value">' + escapeHtml(run.status) + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Mode</div><div class="kv-value">' + escapeHtml(run.runMode) + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Model</div><div class="kv-value">' + escapeHtml(run.model) + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Created</div><div class="kv-value">' + escapeHtml(run.createdAt) + '</div></div>'
            + '</div></div>'
            + '<div class="mini-card"><div class="item-title">Execution</div>'
            + '<div class="kv-grid" style="margin-top: 8px;">'
            + '<div class="kv-row"><div class="kv-label">Started</div><div class="kv-value">' + escapeHtml(run.startedAt || "n/a") + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Completed</div><div class="kv-value">' + escapeHtml(run.completedAt || "n/a") + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Branch</div><div class="kv-value">' + escapeHtml(run.branchId || "n/a") + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Chat</div><div class="kv-value">' + escapeHtml(run.chatId || "n/a") + '</div></div>'
            + '</div></div>'
            + '</div>'
            + '<div class="mini-card"><div class="item-title">Error / Notes</div>'
            + '<div class="hint" style="margin-top: 8px;">' + escapeHtml(run.errorText || "No error recorded.") + '</div>'
            + '</div>';
          foot.innerHTML = '<div class="hint">Detailed run view powered by the universal slide panel.</div>'
            + '<div class="row"><button id="task-detail-close" class="btn secondary">Close</button></div>';
          el("task-detail-close").addEventListener("click", closeSlidePanel);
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
            + '<div class="item-title">' + escapeHtml(file.path) + '</div>'
            + '<div class="hint" style="margin-top: 6px;">source: ' + escapeHtml(file.source || "unknown") + ' | exists: ' + (file.exists ? "yes" : "no") + '</div>'
            + '</div>'
            + '<div class="preview-box">' + escapeHtml(file.contentText || "") + '</div>';
          foot.innerHTML = '<div class="hint">Preview opened from workspace tree.</div>'
            + '<div class="row"><button id="file-preview-close" class="btn secondary">Close</button></div>';
          el("file-preview-close").addEventListener("click", closeSlidePanel);
        }

        if (state.slidePanel.kind === "message-detail") {
          const message = state.slidePanel.payload;
          if (!message) {
            closeSlidePanel();
            return;
          }

          title.textContent = "Message Detail";
          subtitle.textContent = "Message " + message.seqNo;
          body.innerHTML = '<div class="mini-card">'
            + '<div class="kv-grid">'
            + '<div class="kv-row"><div class="kv-label">Role</div><div class="kv-value">' + escapeHtml(message.role) + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Seq</div><div class="kv-value">' + escapeHtml(message.seqNo) + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Run</div><div class="kv-value">' + escapeHtml(message.runId || "manual") + '</div></div>'
            + '<div class="kv-row"><div class="kv-label">Kind</div><div class="kv-value">' + escapeHtml(message.kind || "message") + '</div></div>'
            + '</div>'
            + '</div>'
            + '<div class="preview-box">' + escapeHtml(message.contentText || "") + '</div>';
          foot.innerHTML = '<div class="hint">Message detail in slide panel.</div>'
            + '<div class="row"><button id="message-detail-close" class="btn secondary">Close</button></div>';
          el("message-detail-close").addEventListener("click", closeSlidePanel);
        }

        panel.classList.add("open");
        overlay.classList.add("open");
      }

      function openSlidePanel(kind, payload = null) {
        state.slidePanel.open = true;
        state.slidePanel.kind = kind;
        state.slidePanel.payload = payload;
        renderSlidePanel();
      }

      function renderWorkspaceNodes(nodes = [], depth = 0) {
        if (!nodes.length) {
          return '<div class="empty">Workspace is empty.</div>';
        }

        return nodes.map((node) => {
          const icon = node.type === "directory" ? "▾" : "·";
          const kind = node.type === "directory" ? "dir" : "file";
          const children = Array.isArray(node.children) && node.children.length
            ? '<div class="tree-children">' + renderWorkspaceNodes(node.children, depth + 1) + '</div>'
            : "";
          const openPreviewAction = node.type === "file"
            ? ' data-file-path="' + escapeHtml(node.path) + '"'
            : "";

          return '<div class="file-node">'
            + '<div class="tree-row"' + openPreviewAction + '>'
            + '<span class="tree-toggle">' + icon + '</span>'
            + '<span class="tree-name">' + escapeHtml(node.name) + '</span>'
            + '<span class="tree-type">' + kind + '</span>'
            + '</div>'
            + children
            + '</div>';
        }).join("");
      }

      async function openFilePreview(filePath) {
        if (!state.selectedProjectId) {
          throw new Error("Select a project first.");
        }

        const file = await request("/projects/" + state.selectedProjectId + "/workspace/file?path=" + encodeURIComponent(filePath));
        openSlidePanel("file-preview", file);
      }

      async function deleteMessage(messageId) {
        await fetch(apiBaseUrl + "/messages/" + messageId, {
          method: "DELETE",
        }).then(async (response) => {
          if (!response.ok) {
            const text = await response.text();
            throw new Error(text || ("Delete message failed: " + response.status));
          }
          return response.json();
        });

        await refreshBranchScope();
      }

      async function createChatFromMessage(messageId) {
        const message = state.messages.find((item) => item.id === messageId);
        if (!message) {
          throw new Error("Message not found.");
        }
        if (!state.selectedProjectId) {
          throw new Error("Select a project first.");
        }

        const titleBase = message.contentText.trim().slice(0, 48) || "New chat";
        const chat = await request("/chats", {
          method: "POST",
          body: JSON.stringify({
            projectId: state.selectedProjectId,
            title: "From message: " + titleBase,
          }),
        });

        const branch = await request("/branches", {
          method: "POST",
          body: JSON.stringify({
            chatId: chat.id,
            title: "Main",
          }),
        });

        await request("/messages", {
          method: "POST",
          body: JSON.stringify({
            branchId: branch.id,
            role: "user",
            contentText: message.contentText,
          }),
        });

        state.selectedChatId = chat.id;
        state.selectedBranchId = branch.id;
        await refreshProjectScope();
        await refreshChatScope();
        await refreshBranchScope();
      }

      async function request(path, options = {}) {
        const response = await fetch(\`\${apiBaseUrl}\${path}\`, {
          headers: {
            "Content-Type": "application/json",
            ...(options.headers || {})
          },
          ...options
        });

        if (!response.ok) {
          const text = await response.text();
          throw new Error(text || \`Request failed: \${response.status}\`);
        }

        return response.json();
      }

      function renderProjectTabs() {
        const root = el("project-tabs");
        const tabs = state.projects.map((project) => \`
          <button class="tab \${project.id === state.selectedProjectId ? "active" : ""}" data-project-id="\${project.id}">
            <div class="tab-title">\${escapeHtml(project.name)}</div>
          </button>
        \`).join("");

        root.innerHTML = tabs + \`
          <button id="show-project-create" class="tab tab-add" title="Add project">+</button>
        \`;

        root.querySelectorAll("[data-project-id]").forEach((node) => {
          node.addEventListener("click", () => {
            state.selectedProjectId = node.dataset.projectId;
            state.selectedChatId = null;
            state.selectedBranchId = null;
            withUiError(async () => {
              await refreshProjectScope();
              if (state.selectedChatId) {
                await refreshChatScope();
              }
              if (state.selectedBranchId) {
                await refreshBranchScope();
              }
            });
          });
        });

        el("show-project-create").addEventListener("click", () => {
          const name = window.prompt("Project name");
          if (!name) {
            return;
          }

          const slug = window.prompt("Project slug", name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
          if (!slug) {
            return;
          }

          const description = window.prompt("Project description", "") || "";
          withUiError(() => createProject(name, slug, description));
        });
      }

      function renderProjectDetail() {
        const project = state.projects.find((item) => item.id === state.selectedProjectId);
        const root = el("project-detail");

        if (!project) {
          root.innerHTML = '<div class="subtle">Выбери проект или создай новый через вкладку +.</div>';
          el("current-project").textContent = "none";
          return;
        }

        el("current-project").textContent = project.name;
        root.innerHTML = \`
          <div class="item-title">\${escapeHtml(project.name)}</div>
          <div class="item-meta" style="margin-bottom: 10px;">slug: \${escapeHtml(project.slug)}</div>
          <div class="subtle">\${escapeHtml(project.description || "Описание пока не заполнено.")}</div>
          <div class="hint" style="margin-top: 12px;">
            Model: \${escapeHtml(project.defaultModel)}<br />
            Policy: \${escapeHtml(project.policyMode)}<br />
            Context: \${escapeHtml(project.defaultContextStrategy)}
          </div>
          <button id="open-project-settings" class="btn secondary" style="margin-top: 8px;">Open Project Settings</button>
        \`;
        el("open-project-settings").addEventListener("click", () => openSlidePanel("project-settings"));
      }

      function renderWorkspacePanel() {
        const root = el("workspace-panel");
        const project = state.projects.find((item) => item.id === state.selectedProjectId);

        document.querySelectorAll("[data-sidebar-view]").forEach((node) => {
          node.classList.toggle("active", node.dataset.sidebarView === state.sidebarView);
        });

        if (!project) {
          root.innerHTML = '<div class="empty">Выбери проект, чтобы увидеть workspace, память и настройки.</div>';
          return;
        }

        const memory = project.projectMemory || {};
        const workspace = project.workspace || {};
        const recentRuns = state.runs.slice(0, 3);

        if (state.sidebarView === "memory") {
          const decisionsCount = Array.isArray(memory.projectDecisionsJson) ? memory.projectDecisionsJson.length : 0;
          const knowledgeCount = Array.isArray(memory.knowledgeJson) ? memory.knowledgeJson.length : 0;
          const preferenceCount = memory.preferencesJson && typeof memory.preferencesJson === "object"
            ? Object.keys(memory.preferencesJson).length
            : 0;

          root.innerHTML = \`
            <div class="mini-card">
              <div class="item-title">Project Memory Snapshot</div>
              <div class="kv-grid" style="margin-top: 12px;">
                <div class="kv-row"><div class="kv-label">Version</div><div class="kv-value">\${memory.version || 0}</div></div>
                <div class="kv-row"><div class="kv-label">Preferences</div><div class="kv-value">\${preferenceCount}</div></div>
                <div class="kv-row"><div class="kv-label">Decisions</div><div class="kv-value">\${decisionsCount}</div></div>
                <div class="kv-row"><div class="kv-label">Knowledge items</div><div class="kv-value">\${knowledgeCount}</div></div>
              </div>
            </div>
            <div class="mini-card">
              <div class="item-title">Memory Settings</div>
              <div class="hint" style="margin-top: 8px;">Подробные настройки памяти теперь открываются в slide panel справа.</div>
              <button id="open-memory-settings" class="btn" style="margin-top: 8px;">Open Memory Settings</button>
            </div>
          \`;
          el("open-memory-settings").addEventListener("click", () => openSlidePanel("memory-settings"));
          return;
        }

        if (state.sidebarView === "settings") {
          root.innerHTML = \`
            <div class="mini-card">
              <div class="item-title">Agent Settings</div>
              <div class="kv-grid" style="margin-top: 12px;">
                <div class="kv-row"><div class="kv-label">Model</div><div class="kv-value">\${escapeHtml(project.defaultModel)}</div></div>
                <div class="kv-row"><div class="kv-label">Policy</div><div class="kv-value">\${escapeHtml(project.policyMode)}</div></div>
                <div class="kv-row"><div class="kv-label">Context</div><div class="kv-value">\${escapeHtml(project.defaultContextStrategy)}</div></div>
                <div class="kv-row"><div class="kv-label">Compression</div><div class="kv-value">\${project.enableContextCompression ? "enabled" : "disabled"}</div></div>
                <div class="kv-row"><div class="kv-label">Recent limit</div><div class="kv-value">\${project.defaultRecentMessagesLimit}</div></div>
              </div>
            </div>
            <div class="mini-card">
              <div class="item-title">Workspace Runtime</div>
              <div class="kv-grid" style="margin-top: 12px;">
                <div class="kv-row"><div class="kv-label">Driver</div><div class="kv-value">\${escapeHtml(workspace.storageDriver || "n/a")}</div></div>
                <div class="kv-row"><div class="kv-label">Runtime</div><div class="kv-value">\${escapeHtml(workspace.runtimeProfile || "n/a")}</div></div>
                <div class="kv-row"><div class="kv-label">Status</div><div class="kv-value">\${escapeHtml(workspace.status || "n/a")}</div></div>
              </div>
            </div>
          \`;
          return;
        }

        if (state.sidebarView === "tasks") {
          root.innerHTML = recentRuns.length
            ? recentRuns.map((run) => \`
                <div class="mini-card">
                  <div class="item-title">Run \${escapeHtml(run.id.slice(0, 8))}</div>
                  <div class="item-meta">status: \${escapeHtml(run.status)} | model: \${escapeHtml(run.model)}</div>
                  <div class="hint" style="margin-top: 8px;">created: \${escapeHtml(run.createdAt)}</div>
                </div>
              \`).join("")
            : '<div class="empty">Для проекта пока нет задач в выбранной ветке.</div>';
          return;
        }

        root.innerHTML = \`
          <div class="mini-card">
            <div class="item-title">Workspace Files</div>
            <div class="hint" style="margin-top: 8px;">source: \${escapeHtml(state.workspaceTree?.source || "unknown")} | exists: \${state.workspaceTree?.exists ? "yes" : "no"}</div>
            <div class="file-tree" style="margin-top: 12px;">
              \${renderWorkspaceNodes(state.workspaceTree?.items || [])}
            </div>
          </div>
          <div class="mini-card">
            <div class="item-title">Workspace Runtime</div>
            <div class="hint" style="margin-top: 8px;">storage: \${escapeHtml(workspace.storageDriver || "n/a")} | runtime: \${escapeHtml(workspace.runtimeProfile || "n/a")} | status: \${escapeHtml(workspace.status || "n/a")}</div>
            <div class="hint" style="margin-top: 8px;">root: \${escapeHtml(state.workspaceTree?.rootPath || workspace.rootPath || "not resolved yet")}</div>
          </div>
        \`;
        root.querySelectorAll("[data-file-path]").forEach((node) => {
          node.addEventListener("click", (event) => {
            event.stopPropagation();
            withUiError(() => openFilePreview(node.dataset.filePath));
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

        root.innerHTML = state.chats.map((chat) => \`
          <div class="item \${chat.id === state.selectedChatId ? "active" : ""}" data-chat-id="\${chat.id}">
            <div class="item-title">\${escapeHtml(chat.title)}</div>
            <div class="item-meta">branches: \${chat.branches?.length ?? 0}</div>
          </div>
        \`).join("");

        root.querySelectorAll("[data-chat-id]").forEach((node) => {
          node.addEventListener("click", () => {
            state.selectedChatId = node.dataset.chatId;
            state.selectedBranchId = null;
            state.messagesView.initialized = false;
            state.messagesView.lastMessageKey = "";
            withUiError(async () => {
              await refreshChatScope();
              if (state.selectedBranchId) {
                await refreshBranchScope();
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

        root.innerHTML = state.branches.map((branch) => \`
          <div class="item \${branch.id === state.selectedBranchId ? "active" : ""}" data-branch-id="\${branch.id}">
            <div class="item-title">\${escapeHtml(branch.title)}</div>
            <div class="item-meta">messages: \${branch.messageCount} | status: \${escapeHtml(branch.status)}</div>
          </div>
        \`).join("");

        root.querySelectorAll("[data-branch-id]").forEach((node) => {
          node.addEventListener("click", () => {
            state.selectedBranchId = node.dataset.branchId;
            state.messagesView.initialized = false;
            state.messagesView.lastMessageKey = "";
            withUiError(() => refreshBranchScope());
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
          ? \`Ветка проекта: \${branch.status} | messages: \${branch.messageCount}\`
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

        root.innerHTML = state.messages.map((message) => \`
          <div class="message \${escapeHtml(message.role)}" data-message-id="\${message.id}">
            <div>\${escapeHtml(message.contentText)}</div>
            <div class="message-meta">role: \${escapeHtml(message.role)} | seq: \${message.seqNo} | run: \${message.runId || "manual"}</div>
            <div class="message-actions">
              <button class="icon-btn" data-message-open="\${message.id}" title="Open message">⌘</button>
              <button class="icon-btn" data-message-fork="\${message.id}" title="Create new chat from message">＋</button>
              <button class="icon-btn" data-message-delete="\${message.id}" title="Delete message">✕</button>
            </div>
          </div>
        \`).join("");

        const latestMessage = state.messages[state.messages.length - 1];
        const nextMessageKey = latestMessage ? (latestMessage.id + ":" + state.messages.length) : "";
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
            withUiError(() => createChatFromMessage(node.dataset.messageFork));
          });
        });

        root.querySelectorAll("[data-message-delete]").forEach((node) => {
          node.addEventListener("click", (event) => {
            event.stopPropagation();
            if (!window.confirm("Delete this message?")) {
              return;
            }
            withUiError(() => deleteMessage(node.dataset.messageDelete));
          });
        });

        if (shouldAutoScroll) {
          root.scrollTop = root.scrollHeight;
        }
      }

      function renderRuns() {
        const root = el("runs");

        if (!state.selectedBranchId) {
          root.innerHTML = '<div class="empty">Справа будет таймлайн выполнения после выбора ветки.</div>';
          renderTaskStatus();
          return;
        }

        if (!state.runs.length) {
          root.innerHTML = '<div class="empty">У текущей ветки пока нет run-ов.</div>';
          renderTaskStatus();
          return;
        }

        root.innerHTML = state.runs.map((run) => \`
          <div class="run" data-run-id="\${run.id}">
            <div class="run-title">Run \${escapeHtml(run.id.slice(0, 8))}</div>
            <div class="status-label" style="margin-bottom: 8px;">
              <span class="status-chip \${runStatusClass(run.status)}"></span>
              <span>\${escapeHtml(run.status)}</span>
            </div>
            <div class="run-meta">mode: \${escapeHtml(run.runMode)}</div>
            <div class="run-meta">model: \${escapeHtml(run.model)}</div>
            <div class="run-meta">created: \${escapeHtml(run.createdAt)}</div>
          </div>
        \`).join("");

        root.querySelectorAll("[data-run-id]").forEach((node) => {
          node.addEventListener("click", () => {
            const run = state.runs.find((item) => item.id === node.dataset.runId);
            if (run) {
              openSlidePanel("task-detail", run);
            }
          });
        });

        renderTaskStatus();
      }

      function renderTaskStatus() {
        const currentRun = state.runs[0] || null;
        const taskTitle = el("task-title");
        const taskSubtitle = el("task-subtitle");
        const taskDot = el("task-dot");
        const taskStatus = el("task-status");
        const taskProgress = el("task-progress");
        const taskHint = el("task-hint");

        if (!currentRun) {
          taskTitle.textContent = "No active run";
          taskSubtitle.textContent = "Запусти run для текущей ветки проекта.";
          taskDot.className = "dot";
          taskStatus.textContent = "idle";
          taskProgress.style.width = "0%";
          taskHint.textContent = "Ожидание новой задачи.";
          return;
        }

        taskTitle.textContent = \`Run \${currentRun.id.slice(0, 8)}\`;
        taskSubtitle.textContent = \`mode: \${currentRun.runMode} | model: \${currentRun.model}\`;
        taskDot.className = \`dot \${runStatusClass(currentRun.status)}\`;
        taskStatus.textContent = currentRun.status;
        taskProgress.style.width = \`\${progressByStatus(currentRun.status)}%\`;
        taskHint.textContent = currentRun.status === "completed"
          ? "Worker завершил задачу и записал результат в чат."
          : currentRun.status === "failed"
            ? "Run завершился ошибкой. Проверь очередь, worker и sandbox."
            : currentRun.status === "running"
              ? "Worker сейчас обрабатывает задачу."
              : "Задача поставлена в очередь и ждёт worker.";
      }

      async function loadWorkspaceTree() {
        if (!state.selectedProjectId) {
          state.workspaceTree = null;
          return;
        }

        state.workspaceTree = await request("/projects/" + state.selectedProjectId + "/workspace/tree");
      }

      async function saveProjectMemory() {
        const project = state.projects.find((item) => item.id === state.selectedProjectId);
        if (!project) {
          throw new Error("Select a project first.");
        }

        const currentMemory = project.projectMemory || {};
        const currentProfile = currentMemory.profileJson || {};
        const currentPreferences = currentMemory.preferencesJson || {};

        const updatedMemory = await request("/projects/" + project.id + "/memory", {
          method: "PATCH",
          body: JSON.stringify({
            profileJson: {
              ...currentProfile,
              projectBrief: readText("memory-project-brief"),
              promptNotes: readText("memory-prompt-notes"),
            },
            preferencesJson: {
              ...currentPreferences,
              workingRules: readText("memory-working-rules"),
              responseStyle: readText("memory-response-style"),
            },
            projectDecisionsJson: parseLineText(readText("memory-decisions-text")),
            knowledgeJson: parseLineText(readText("memory-knowledge-text")),
          }),
        });

        state.projects = state.projects.map((item) =>
          item.id === project.id ? { ...item, projectMemory: updatedMemory } : item
        );
        renderWorkspacePanel();
        renderSlidePanel();
        setBanner("Project memory saved.", "success");
      }

      async function saveProjectSettings() {
        const project = state.projects.find((item) => item.id === state.selectedProjectId);
        if (!project) {
          throw new Error("Select a project first.");
        }

        const updatedProject = await request("/projects/" + project.id + "/settings", {
          method: "PATCH",
          body: JSON.stringify({
            defaultModel: el("project-default-model").value,
            apiProvider: el("project-api-provider").value,
            apiKey: el("project-api-key").value.trim(),
          }),
        });

        state.projects = state.projects.map((item) =>
          item.id === project.id ? updatedProject : item
        );
        renderProjectDetail();
        renderWorkspacePanel();
        renderSlidePanel();
        setBanner("Project settings saved.", "success");
      }

      async function loadProjects() {
        const response = await request("/projects");
        state.projects = response.items || [];
        state.selectedProjectId = pickExistingOrFirst(state.projects, state.selectedProjectId);
        renderProjectTabs();
        renderProjectDetail();
        renderWorkspacePanel();
        renderComposerStatus();
      }

      async function refreshProjectScope() {
        renderProjectTabs();
        renderProjectDetail();
        renderWorkspacePanel();

        if (!state.selectedProjectId) {
          state.chats = [];
          state.branches = [];
          state.messages = [];
          state.runs = [];
          renderChats();
          renderBranches();
          renderMessages();
          renderRuns();
          renderWorkspacePanel();
          renderComposerStatus();
          return;
        }

        await loadWorkspaceTree();
        const chatsResponse = await request(\`/chats?projectId=\${state.selectedProjectId}\`);
        state.chats = chatsResponse.items || [];
        state.selectedChatId = pickExistingOrFirst(state.chats, state.selectedChatId);
        if (!state.selectedChatId) {
          state.selectedBranchId = null;
        }
        renderChats();
        renderBranches();
        renderMessages();
        renderRuns();
        renderWorkspacePanel();
        renderComposerStatus();
      }

      async function refreshChatScope() {
        renderChats();

        if (!state.selectedChatId) {
          state.branches = [];
          state.messages = [];
          state.runs = [];
          renderBranches();
          renderMessages();
          renderRuns();
          renderWorkspacePanel();
          renderComposerStatus();
          return;
        }

        const branchesResponse = await request(\`/branches?chatId=\${state.selectedChatId}\`);
        state.branches = branchesResponse.items || [];
        state.selectedBranchId = pickExistingOrFirst(state.branches, state.selectedBranchId);
        renderBranches();
        renderMessages();
        renderRuns();
        restartBranchPolling();
        renderWorkspacePanel();
        renderComposerStatus();
      }

      async function refreshBranchScope(options = {}) {
        const { silent = false } = options;
        renderBranches();

        if (!state.selectedBranchId) {
          state.messages = [];
          state.runs = [];
          renderMessages();
          renderRuns();
          restartBranchPolling();
          renderWorkspacePanel();
          renderComposerStatus();
          return;
        }

        const [messagesResponse, runsResponse, branch] = await Promise.all([
          request(\`/messages?branchId=\${state.selectedBranchId}\`),
          request(\`/runs?branchId=\${state.selectedBranchId}\`),
          request(\`/branches/\${state.selectedBranchId}\`)
        ]);

        state.messages = messagesResponse.items || [];
        state.runs = runsResponse.items || [];
        state.branches = state.branches.map((item) => item.id === branch.id ? branch : item);

        renderBranches();
        renderMessages();
        renderRuns();
        renderWorkspacePanel();
        renderComposerStatus();

        const hasActiveRun = state.runs.some((run) => run.status === "queued" || run.status === "running");
        if (!hasActiveRun && silent) {
          setBanner("");
        }
        if (!hasActiveRun && state.composerState.mode !== "idle") {
          setComposerState("idle");
        }
        if (!hasActiveRun) {
          renderComposerStatus();
        }

        restartBranchPolling();
      }

      async function createProject(nameArg, slugArg, descriptionArg) {
        const name = String(nameArg || "").trim();
        const slug = String(slugArg || "").trim();
        const description = String(descriptionArg || "").trim();

        if (!name || !slug) {
          throw new Error("Project name and slug are required.");
        }

        const project = await request("/projects", {
          method: "POST",
          body: JSON.stringify({ name, slug, description })
        });

        state.selectedProjectId = project.id;
        await loadProjects();
        await refreshProjectScope();
        if (state.selectedChatId) {
          await refreshChatScope();
        }
      }

      async function createChat() {
        if (!state.selectedProjectId) {
          throw new Error("Select a project first.");
        }

        const title = el("chat-title").value.trim();
        if (!title) {
          throw new Error("Chat title is required.");
        }

        const chat = await request("/chats", {
          method: "POST",
          body: JSON.stringify({
            projectId: state.selectedProjectId,
            title
          })
        });

        el("chat-title").value = "";
        state.selectedChatId = chat.id;
        await refreshProjectScope();
        await refreshChatScope();
        if (state.selectedBranchId) {
          await refreshBranchScope();
        }
      }

      async function createBranch() {
        if (!state.selectedChatId) {
          throw new Error("Select a chat first.");
        }

        const title = el("branch-title").value.trim();
        if (!title) {
          throw new Error("Branch title is required.");
        }

        const branch = await request("/branches", {
          method: "POST",
          body: JSON.stringify({
            chatId: state.selectedChatId,
            title
          })
        });

        el("branch-title").value = "";
        state.selectedBranchId = branch.id;
        await refreshChatScope();
        await refreshBranchScope();
      }

      async function sendMessage() {
        if (!state.selectedBranchId) {
          throw new Error("Select a branch first.");
        }
        if (!state.selectedProjectId || !state.selectedChatId) {
          throw new Error("Choose project, chat and branch first.");
        }

        const contentText = el("message-input").value.trim();
        if (!contentText) {
          throw new Error("Message text is required.");
        }

        setComposerState("queued", "Отправляем сообщение в чат...");

        await request("/messages", {
          method: "POST",
          body: JSON.stringify({
            branchId: state.selectedBranchId,
            role: "user",
            contentText
          })
        });

        el("message-input").value = "";
        setComposerState("queued", "Сообщение доставлено. Запускаем агента...");
        await refreshBranchScope();
        await request("/runs", {
          method: "POST",
          body: JSON.stringify({
            projectId: state.selectedProjectId,
            chatId: state.selectedChatId,
            branchId: state.selectedBranchId
          })
        });
        setComposerState("running", "Агент обрабатывает сообщение...");
        await refreshBranchScope();
        setTimeout(() => {
          refreshBranchScope({ silent: true }).catch((error) => setBanner(error.message || "Run refresh failed"));
        }, 700);
      }

      async function createRun() {
        if (!state.selectedProjectId || !state.selectedChatId || !state.selectedBranchId) {
          throw new Error("Choose project, chat and branch first.");
        }

        setComposerState("queued", "Запускаем повторную обработку...");
        await request("/runs", {
          method: "POST",
          body: JSON.stringify({
            projectId: state.selectedProjectId,
            chatId: state.selectedChatId,
            branchId: state.selectedBranchId
          })
        });

        setComposerState("running", "Агент обрабатывает ветку...");
        await refreshBranchScope();
        setTimeout(() => {
          refreshBranchScope({ silent: true }).catch((error) => setBanner(error.message || "Run refresh failed"));
        }, 700);
      }

      async function withUiError(fn) {
        try {
          setBanner("");
          await fn();
        } catch (error) {
          setComposerState("idle");
          setBanner(error.message || "Unknown UI error");
        }
      }

      el("create-chat").addEventListener("click", () => withUiError(createChat));
      el("create-branch").addEventListener("click", () => withUiError(createBranch));
      el("send-message").addEventListener("click", () => withUiError(sendMessage));
      el("create-run").addEventListener("click", () => withUiError(createRun));
      el("slide-panel-close").addEventListener("click", closeSlidePanel);
      el("slide-panel-overlay").addEventListener("click", closeSlidePanel);
      document.querySelectorAll("[data-sidebar-view]").forEach((node) => {
        node.addEventListener("click", () => {
          state.sidebarView = node.dataset.sidebarView;
          renderWorkspacePanel();
        });
      });
      el("refresh-all").addEventListener("click", () =>
        withUiError(async () => {
          await loadProjects();
          await refreshProjectScope();
          if (state.selectedChatId) {
            await refreshChatScope();
          }
          if (state.selectedBranchId) {
            await refreshBranchScope();
          }
          renderComposerStatus();
        })
      );

      (async () => {
        await withUiError(async () => {
          await loadProjects();
          await refreshProjectScope();
          if (state.selectedChatId) {
            await refreshChatScope();
          }
          if (state.selectedBranchId) {
            await refreshBranchScope();
          }
          renderComposerStatus();
        });
      })();
    </script>
  </body>
</html>`;

http
  .createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
  })
  .listen(port, () => {
    console.log(`web listening on ${port}`);
  });
