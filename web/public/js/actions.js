import {
  apiBaseUrl,
  canMarkTaskBlocked,
  canMarkTaskDone,
  canSendTaskBackToExecution,
  currentBranchTask,
  parseLineText,
  pickExistingOrFirst,
} from "./state.js";

export function createActions(ctx) {
  const { api, el, state } = ctx;
  let branchPollTimer = null;

  function getSelectedProject() {
    return state.projects.find((item) => item.id === state.selectedProjectId) || null;
  }

  function getProjectMcpServers(project) {
    const servers = project?.projectMemory?.preferencesJson?.mcpServers;
    return Array.isArray(servers) ? servers : [];
  }

  function normalizeMcpServer(server) {
    return {
      name: String(server?.name || "").trim(),
      transport: String(server?.transport || "stdio").trim() || "stdio",
      enabled: server?.enabled !== false,
      allowWriteTools: Boolean(server?.allowWriteTools),
      timeoutMs: server?.timeoutMs === "" || server?.timeoutMs == null ? undefined : Number(server.timeoutMs),
      command: String(server?.command || "").trim(),
      args: Array.isArray(server?.args) ? server.args : [],
      cwd: String(server?.cwd || "").trim(),
      url: String(server?.url || "").trim(),
      headers: server?.headers && typeof server.headers === "object" && !Array.isArray(server.headers) ? server.headers : {},
      env: server?.env && typeof server.env === "object" && !Array.isArray(server.env) ? server.env : {},
    };
  }

  async function saveProjectMcpServers(servers, successMessage = "MCP settings saved.") {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const updatedProject = await api.request(`/projects/${project.id}/settings`, {
      method: "PATCH",
      body: JSON.stringify({
        mcpServersJsonText: JSON.stringify(servers, null, 2),
      }),
    });

    state.projects = state.projects.map((item) => (item.id === project.id ? updatedProject : item));
    ctx.renderer.renderProjectDetail();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner(successMessage, "success");
    return updatedProject;
  }

  function readText(id) {
    const node = el(id);
    return node ? node.value.trim() : "";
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
        ctx.renderer.setBanner(error.message || "Polling failed");
      });
    }, 1200);
  }

  function openCreateProjectPrompt() {
    ctx.renderer.openProjectModal(async ({ name, slug, description }) => {
      await createProject(name, slug, description);
    });
  }

  async function openFilePreview(filePath) {
    if (!state.selectedProjectId) {
      throw new Error("Select a project first.");
    }

    const file = await api.request(`/projects/${state.selectedProjectId}/workspace/file?path=${encodeURIComponent(filePath)}`);
    ctx.renderer.openSlidePanel("file-preview", file);
  }

  async function deleteMessage(messageId) {
    await fetch(`${apiBaseUrl}/messages/${messageId}`, {
      method: "DELETE",
    }).then(async (response) => {
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || `Delete message failed: ${response.status}`);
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
    const chat = await api.request("/chats", {
      method: "POST",
      body: JSON.stringify({
        projectId: state.selectedProjectId,
        title: `From message: ${titleBase}`,
      }),
    });

    const branch = await api.request("/branches", {
      method: "POST",
      body: JSON.stringify({
        chatId: chat.id,
        title: "Main",
      }),
    });

    await api.request("/messages", {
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

  async function renameBranch(branchId) {
    const branch = state.branches.find((item) => item.id === branchId);
    if (!branch) {
      throw new Error("Branch not found.");
    }

    ctx.renderer.openBranchRenameModal(branch, async ({ title }) => {
      if (title.length < 2) {
        throw new Error("Branch title must be at least 2 characters.");
      }

      await api.request(`/branches/${branchId}`, {
        method: "PATCH",
        body: JSON.stringify({ title }),
      });

      await refreshChatScope();
      await refreshBranchScope();
    });
  }

  async function updateTaskStage(taskId, stage) {
    const task = state.tasks.find((item) => item.id === taskId) || currentBranchTask(state);
    if (!task) {
      throw new Error("Task not found.");
    }

    if (stage === "done" && !canMarkTaskDone(task)) {
      throw new Error("Task cannot be completed before validation is finished.");
    }

    if (stage === "execution" && !canSendTaskBackToExecution(task)) {
      throw new Error("Task cannot move to execution from the current stage.");
    }

    if (stage === "blocked" && !canMarkTaskBlocked(task)) {
      throw new Error("Task cannot be blocked from the current stage.");
    }

    const stagePayload = stage === "done"
      ? {
          stage: "done",
          status: "done",
          currentStep: "Task completed.",
          expectedAction: "none",
        }
      : stage === "blocked"
        ? {
            stage: "blocked",
            status: "blocked",
            currentStep: "Task is blocked and requires attention.",
            expectedAction: "resolve_blocker",
          }
        : {
            stage: "execution",
            status: "active",
            currentStep: "Continue execution after validation or unblock.",
            expectedAction: "agent_execute",
          };

    await api.request(`/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify(stagePayload),
    });

    await refreshBranchScope();
  }

  async function pauseTask(taskId) {
    await api.request(`/tasks/${taskId}/pause`, {
      method: "POST",
    });
    await refreshBranchScope();
  }

  async function startContinuationRun(taskId) {
    if (!state.selectedProjectId || !state.selectedChatId || !state.selectedBranchId) {
      return;
    }

    const latestRun = state.runs[0] || null;
    if (!latestRun || latestRun.taskId !== taskId || latestRun.status !== "paused") {
      return;
    }

    ctx.renderer.setComposerState("queued", "Задача возобновлена. Продолжаем выполнение...");
    await api.request("/runs", {
      method: "POST",
      body: JSON.stringify({
        projectId: state.selectedProjectId,
        chatId: state.selectedChatId,
        branchId: state.selectedBranchId,
      }),
    });
    ctx.renderer.setComposerState("running", "Агент продолжает выполнение после паузы...");
  }

  async function resumeTask(taskId) {
    await api.request(`/tasks/${taskId}/resume`, {
      method: "POST",
    });
    await startContinuationRun(taskId);
    await refreshBranchScope();
    setTimeout(() => {
      refreshBranchScope({ silent: true }).catch((error) => ctx.renderer.setBanner(error.message || "Run refresh failed"));
    }, 700);
  }

  async function confirmTaskPlan(taskId) {
    const task = state.tasks.find((item) => item.id === taskId) || currentBranchTask(state);
    if (!task) {
      throw new Error("Task not found.");
    }

    if (!state.selectedProjectId || !state.selectedChatId || !state.selectedBranchId) {
      throw new Error("Choose project, chat and branch first.");
    }

    await api.request(`/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({
        stage: "execution",
        status: "active",
        currentStep: "Execute the approved plan and produce the result.",
        expectedAction: "agent_execute",
      }),
    });

    await api.request("/messages", {
      method: "POST",
      body: JSON.stringify({
        branchId: state.selectedBranchId,
        role: "user",
        contentText: "План подтвержден. Переходи к выполнению.",
      }),
    });

    ctx.renderer.setComposerState("queued", "План подтвержден. Запускаем выполнение...");
    await api.request("/runs", {
      method: "POST",
      body: JSON.stringify({
        projectId: state.selectedProjectId,
        chatId: state.selectedChatId,
        branchId: state.selectedBranchId,
      }),
    });

    ctx.renderer.setComposerState("running", "Агент выполняет подтвержденный план...");
    await refreshBranchScope();
    setTimeout(() => {
      refreshBranchScope({ silent: true }).catch((error) => ctx.renderer.setBanner(error.message || "Run refresh failed"));
    }, 700);
  }

  async function loadWorkspaceTree() {
    if (!state.selectedProjectId) {
      state.workspaceTree = null;
      return;
    }

    state.workspaceTree = await api.request(`/projects/${state.selectedProjectId}/workspace/tree`);
  }

  async function saveProjectMemory() {
    const project = state.projects.find((item) => item.id === state.selectedProjectId);
    if (!project) {
      throw new Error("Select a project first.");
    }

    const currentMemory = project.projectMemory || {};
    const currentProfile = currentMemory.profileJson || {};
    const currentPreferences = currentMemory.preferencesJson || {};

    const updatedMemory = await api.request(`/projects/${project.id}/memory`, {
      method: "PATCH",
      body: JSON.stringify({
        profileJson: {
          ...currentProfile,
          projectBrief: readText("memory-project-brief"),
          promptNotes: readText("memory-prompt-notes"),
          invariants: readText("memory-invariants"),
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

    state.projects = state.projects.map((item) => (
      item.id === project.id ? { ...item, projectMemory: updatedMemory } : item
    ));
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner("Project memory saved.", "success");
  }

  async function saveUserProfile() {
    const panelPayload = state.slidePanel.payload || {};
    const existingProfile = panelPayload.create
      ? null
      : state.userProfiles.find((item) => item.id === panelPayload.profileId) || null;
    const name = readText("profile-name");

    if (name.length < 2) {
      throw new Error("Profile name must be at least 2 characters.");
    }

    const body = {
      name,
      description: readText("profile-description"),
      identityJson: {
        userRole: readText("profile-user-role"),
        aboutUser: readText("profile-about-user"),
      },
      preferencesJson: {
        language: readText("profile-language") || "ru",
        tone: readText("profile-tone"),
        responseFormat: readText("profile-response-format"),
        codingStyle: readText("profile-coding-style"),
        interactionRules: readText("profile-interaction-rules"),
      },
      constraintsJson: {
        hardConstraints: readText("profile-hard-constraints"),
        forbiddenActions: readText("profile-forbidden-actions"),
      },
    };

    let savedProfile;
    if (existingProfile) {
      savedProfile = await api.request(`/user-profiles/${existingProfile.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      state.userProfiles = state.userProfiles.map((item) => (item.id === savedProfile.id ? savedProfile : item));
      state.projects = state.projects.map((item) => (
        item.userProfile?.id === savedProfile.id ? { ...item, userProfile: savedProfile } : item
      ));
    } else {
      savedProfile = await api.request("/user-profiles", {
        method: "POST",
        body: JSON.stringify(body),
      });
      state.userProfiles = [savedProfile, ...state.userProfiles];

      const project = state.projects.find((item) => item.id === state.selectedProjectId);
      if (project) {
        const updatedProject = await api.request(`/projects/${project.id}/settings`, {
          method: "PATCH",
          body: JSON.stringify({
            userProfileId: savedProfile.id,
          }),
        });

        state.projects = state.projects.map((item) => (item.id === project.id ? updatedProject : item));
      }
    }

    state.slidePanel.payload = { profileId: savedProfile.id };
    ctx.renderer.renderProjectDetail();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner("User profile saved.", "success");
  }

  async function saveProjectSettings() {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const mcpTextNode = el("project-mcp-servers");
    const mcpServersJsonText = mcpTextNode
      ? mcpTextNode.value.trim()
      : JSON.stringify(getProjectMcpServers(project), null, 2);

    const updatedProject = await api.request(`/projects/${project.id}/settings`, {
      method: "PATCH",
      body: JSON.stringify({
        defaultModel: el("project-default-model").value,
        apiProvider: el("project-api-provider").value,
        apiKey: el("project-api-key").value.trim(),
        userProfileId: el("project-user-profile").value,
        mcpServersJsonText,
      }),
    });

    state.projects = state.projects.map((item) => (item.id === project.id ? updatedProject : item));
    ctx.renderer.renderProjectDetail();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner("Project settings saved.", "success");
  }

  async function saveMcpServerSettings() {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const payload = state.slidePanel.payload || {};
    const originalName = String(payload.serverName || "").trim();
    const name = readText("mcp-server-name");
    const transport = el("mcp-server-transport").value;
    const enabled = Boolean(el("mcp-server-enabled")?.checked);
    const allowWriteTools = Boolean(el("mcp-server-allow-write")?.checked);
    const command = readText("mcp-server-command");
    const cwd = readText("mcp-server-cwd");
    const url = readText("mcp-server-url");
    const timeoutRaw = readText("mcp-server-timeout");

    if (!name) {
      throw new Error("Server name is required.");
    }

    let args = [];
    const argsText = readText("mcp-server-args");
    if (argsText) {
      args = JSON.parse(argsText);
      if (!Array.isArray(args)) {
        throw new Error("Args must be a JSON array.");
      }
    }

    let headers = {};
    const headersText = readText("mcp-server-headers");
    if (headersText) {
      headers = JSON.parse(headersText);
      if (!headers || typeof headers !== "object" || Array.isArray(headers)) {
        throw new Error("Headers must be a JSON object.");
      }
    }

    let env = {};
    const envText = readText("mcp-server-env");
    if (envText) {
      env = JSON.parse(envText);
      if (!env || typeof env !== "object" || Array.isArray(env)) {
        throw new Error("Env must be a JSON object.");
      }
    }

    if (transport === "stdio" && !command) {
      throw new Error("Command is required for stdio transport.");
    }

    if ((transport === "streamable_http" || transport === "sse") && !url) {
      throw new Error("URL is required for HTTP and SSE transports.");
    }

    const timeoutMs = timeoutRaw ? Number(timeoutRaw) : undefined;
    if (timeoutRaw && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
      throw new Error("Timeout must be a positive number.");
    }

    const nextServer = normalizeMcpServer({
      name,
      transport,
      enabled,
      allowWriteTools,
      timeoutMs,
      command,
      args,
      cwd,
      url,
      headers,
      env,
    });

    const existingServers = getProjectMcpServers(project);
    const hasDuplicate = existingServers.some((item) => item.name === name && item.name !== originalName);
    if (hasDuplicate) {
      throw new Error("Server with this name already exists.");
    }

    const nextServers = existingServers
      .filter((item) => item.name !== originalName)
      .concat(nextServer)
      .sort((a, b) => a.name.localeCompare(b.name));

    await saveProjectMcpServers(nextServers, originalName ? "MCP server updated." : "MCP server added.");
    ctx.renderer.openSlidePanel("mcp-servers");
  }

  async function deleteMcpServer(serverName) {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const nextServers = getProjectMcpServers(project).filter((item) => item.name !== serverName);
    await saveProjectMcpServers(nextServers, "MCP server deleted.");
    ctx.renderer.openSlidePanel("mcp-servers");
  }

  async function toggleMcpServerEnabled(serverName) {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const nextServers = getProjectMcpServers(project).map((item) => (
      item.name === serverName
        ? { ...item, enabled: item.enabled === false }
        : item
    ));

    await saveProjectMcpServers(nextServers, "MCP server status updated.");
  }

  async function testMcpServer(serverName) {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    await api.request(`/projects/${project.id}/mcp/servers/${encodeURIComponent(serverName)}/test`, {
      method: "POST",
    });

    ctx.renderer.setBanner(`MCP server "${serverName}" is reachable.`, "success");
  }

  async function loadMcpServerCatalog(serverName) {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const catalog = await api.request(`/projects/${project.id}/mcp/servers/${encodeURIComponent(serverName)}/catalog`);
    state.slidePanel.payload = {
      ...(state.slidePanel.payload || {}),
      serverName,
      catalog,
    };
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner(`Capabilities for "${serverName}" loaded.`, "success");
  }

  async function loadUserProfiles() {
    const response = await api.request("/user-profiles");
    state.userProfiles = response.items || [];
  }

  async function loadProjects() {
    const response = await api.request("/projects");
    state.projects = response.items || [];
    state.selectedProjectId = pickExistingOrFirst(state.projects, state.selectedProjectId);
    ctx.renderer.renderProjectTabs();
    ctx.renderer.renderProjectDetail();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderComposerStatus();
  }

  async function refreshProjectScope() {
    ctx.renderer.renderProjectTabs();
    ctx.renderer.renderProjectDetail();
    ctx.renderer.renderWorkspacePanel();

    if (!state.selectedProjectId) {
      state.chats = [];
      state.branches = [];
      state.messages = [];
      state.runs = [];
      state.tasks = [];
      ctx.renderer.renderChats();
      ctx.renderer.renderBranches();
      ctx.renderer.renderMessages();
      ctx.renderer.renderRuns();
      ctx.renderer.renderWorkspacePanel();
      ctx.renderer.renderComposerStatus();
      return;
    }

    await loadWorkspaceTree();
    const chatsResponse = await api.request(`/chats?projectId=${state.selectedProjectId}`);
    state.chats = chatsResponse.items || [];
    state.selectedChatId = pickExistingOrFirst(state.chats, state.selectedChatId);
    if (!state.selectedChatId) {
      state.selectedBranchId = null;
    }
    ctx.renderer.renderChats();
    ctx.renderer.renderBranches();
    ctx.renderer.renderMessages();
    ctx.renderer.renderRuns();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderComposerStatus();
  }

  async function refreshChatScope() {
    ctx.renderer.renderChats();

    if (!state.selectedChatId) {
      state.branches = [];
      state.messages = [];
      state.runs = [];
      state.tasks = [];
      ctx.renderer.renderBranches();
      ctx.renderer.renderMessages();
      ctx.renderer.renderRuns();
      ctx.renderer.renderWorkspacePanel();
      ctx.renderer.renderComposerStatus();
      return;
    }

    const branchesResponse = await api.request(`/branches?chatId=${state.selectedChatId}`);
    state.branches = branchesResponse.items || [];
    state.selectedBranchId = pickExistingOrFirst(state.branches, state.selectedBranchId);
    ctx.renderer.renderBranches();
    ctx.renderer.renderMessages();
    ctx.renderer.renderRuns();
    restartBranchPolling();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderComposerStatus();
  }

  async function refreshBranchScope(options = {}) {
    const { silent = false } = options;
    ctx.renderer.renderBranches();

    if (!state.selectedBranchId) {
      state.messages = [];
      state.runs = [];
      state.tasks = [];
      ctx.renderer.renderMessages();
      ctx.renderer.renderRuns();
      restartBranchPolling();
      ctx.renderer.renderWorkspacePanel();
      ctx.renderer.renderComposerStatus();
      return;
    }

    const [messagesResponse, runsResponse, tasksResponse, branch] = await Promise.all([
      api.request(`/messages?branchId=${state.selectedBranchId}`),
      api.request(`/runs?branchId=${state.selectedBranchId}`),
      api.request(`/tasks?branchId=${state.selectedBranchId}`),
      api.request(`/branches/${state.selectedBranchId}`),
    ]);

    state.messages = messagesResponse.items || [];
    state.runs = runsResponse.items || [];
    state.tasks = tasksResponse.items || [];
    state.branches = state.branches.map((item) => (item.id === branch.id ? branch : item));

    ctx.renderer.renderBranches();
    ctx.renderer.renderMessages();
    ctx.renderer.renderRuns();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderComposerStatus();

    const hasActiveRun = state.runs.some((run) => run.status === "queued" || run.status === "running");
    if (!hasActiveRun && silent) {
      ctx.renderer.setBanner("");
    }
    if (!hasActiveRun && state.composerState.mode !== "idle") {
      ctx.renderer.setComposerState("idle");
    }
    if (!hasActiveRun) {
      ctx.renderer.renderComposerStatus();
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

    const project = await api.request("/projects", {
      method: "POST",
      body: JSON.stringify({ name, slug, description }),
    });

    state.selectedProjectId = project.id;
    await loadUserProfiles();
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

    ctx.renderer.openChatCreateModal(async ({ title }) => {
      if (!title) {
        throw new Error("Chat title is required.");
      }

      const chat = await api.request("/chats", {
        method: "POST",
        body: JSON.stringify({
          projectId: state.selectedProjectId,
          title,
        }),
      });

      state.selectedChatId = chat.id;
      await refreshProjectScope();
      await refreshChatScope();
      if (state.selectedBranchId) {
        await refreshBranchScope();
      }
    });
  }

  async function createBranch() {
    if (!state.selectedChatId) {
      throw new Error("Select a chat first.");
    }

    ctx.renderer.openBranchCreateModal(async ({ title }) => {
      if (!title) {
        throw new Error("Branch title is required.");
      }

      const branch = await api.request("/branches", {
        method: "POST",
        body: JSON.stringify({
          chatId: state.selectedChatId,
          title,
        }),
      });

      state.selectedBranchId = branch.id;
      await refreshChatScope();
      await refreshBranchScope();
    });
  }

  async function sendMessage() {
    if (!state.selectedBranchId) {
      throw new Error("Select a branch first.");
    }
    if (!state.selectedProjectId || !state.selectedChatId) {
      throw new Error("Choose project, chat and branch first.");
    }
    const task = currentBranchTask(state);
    if (task && (task.stage === "paused" || task.status === "paused")) {
      throw new Error("Task is paused. Resume it before sending the next message to the agent.");
    }

    const contentText = el("message-input").value.trim();
    if (!contentText) {
      throw new Error("Message text is required.");
    }

    ctx.renderer.setComposerState("queued", "Отправляем сообщение в чат...");

    await api.request("/messages", {
      method: "POST",
      body: JSON.stringify({
        branchId: state.selectedBranchId,
        role: "user",
        contentText,
      }),
    });

    el("message-input").value = "";
    ctx.renderer.setComposerState("queued", "Сообщение доставлено. Запускаем агента...");
    await refreshBranchScope();
    await api.request("/runs", {
      method: "POST",
      body: JSON.stringify({
        projectId: state.selectedProjectId,
        chatId: state.selectedChatId,
        branchId: state.selectedBranchId,
      }),
    });
    ctx.renderer.setComposerState("running", "Агент обрабатывает сообщение...");
    await refreshBranchScope();
    setTimeout(() => {
      refreshBranchScope({ silent: true }).catch((error) => ctx.renderer.setBanner(error.message || "Run refresh failed"));
    }, 700);
  }

  async function createRun() {
    if (!state.selectedProjectId || !state.selectedChatId || !state.selectedBranchId) {
      throw new Error("Choose project, chat and branch first.");
    }
    const task = currentBranchTask(state);
    if (task && (task.stage === "paused" || task.status === "paused")) {
      throw new Error("Task is paused. Resume it before starting a new run.");
    }

    ctx.renderer.setComposerState("queued", "Запускаем повторную обработку...");
    await api.request("/runs", {
      method: "POST",
      body: JSON.stringify({
        projectId: state.selectedProjectId,
        chatId: state.selectedChatId,
        branchId: state.selectedBranchId,
      }),
    });

    ctx.renderer.setComposerState("running", "Агент обрабатывает ветку...");
    await refreshBranchScope();
    setTimeout(() => {
      refreshBranchScope({ silent: true }).catch((error) => ctx.renderer.setBanner(error.message || "Run refresh failed"));
    }, 700);
  }

  return {
    confirmTaskPlan,
    createBranch,
    createChat,
    createChatFromMessage,
    createProject,
    createRun,
    deleteMcpServer,
    deleteMessage,
    loadProjects,
    loadMcpServerCatalog,
    loadUserProfiles,
    openCreateProjectPrompt,
    openFilePreview,
    pauseTask,
    refreshBranchScope,
    refreshChatScope,
    refreshProjectScope,
    renameBranch,
    resumeTask,
    saveProjectMemory,
    saveMcpServerSettings,
    saveProjectSettings,
    saveUserProfile,
    sendMessage,
    testMcpServer,
    toggleMcpServerEnabled,
    updateTaskStage,
  };
}
