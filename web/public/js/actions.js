import {
  apiBaseUrl,
  buildDefaultTaskWorkflowGraph,
  canMarkTaskBlocked,
  canMarkTaskDone,
  canSendTaskBackToExecution,
  currentBranchTask,
  defaultTaskWorkflowStateMap,
  parseLineText,
  pickExistingOrFirst,
  validateTaskWorkflowDefinition,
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

  function getProjectManualMcpServers(project) {
    const servers = project?.projectMemory?.preferencesJson?.mcpServersManual;
    return Array.isArray(servers) ? servers : [];
  }

  function getProjectGeneratedMcpServers(project) {
    const servers = project?.projectMemory?.preferencesJson?.mcpServersGenerated;
    return Array.isArray(servers) ? servers : [];
  }

  function getProjectMcpAdapterIds(project) {
    const adapterIds = project?.projectMemory?.preferencesJson?.mcpAdapterIds;
    return Array.isArray(adapterIds) ? adapterIds.filter((item) => typeof item === "string" && item.trim()) : [];
  }

  function normalizeMcpServer(server) {
    return {
      name: String(server?.name || "").trim(),
      transport: String(server?.transport || "stdio").trim() || "stdio",
      enabled: server?.enabled !== false,
      allowWriteTools: Boolean(server?.allowWriteTools),
      timeoutMs: server?.timeoutMs === "" || server?.timeoutMs == null ? undefined : Number(server.timeoutMs),
      sourceType: String(server?.sourceType || "manual").trim() || "manual",
      sourceAdapterId: String(server?.sourceAdapterId || "").trim(),
      sourceAdapterName: String(server?.sourceAdapterName || "").trim(),
      command: String(server?.command || "").trim(),
      args: Array.isArray(server?.args) ? server.args : [],
      cwd: String(server?.cwd || "").trim(),
      url: String(server?.url || "").trim(),
      headers: server?.headers && typeof server.headers === "object" && !Array.isArray(server.headers) ? server.headers : {},
      env: server?.env && typeof server.env === "object" && !Array.isArray(server.env) ? server.env : {},
    };
  }

  function sanitizeAdapterServerName(name) {
    return String(name || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "adapter";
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

  async function saveProjectMcpAdapterIds(adapterIds, successMessage = "MCP adapter links saved.") {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const currentMemory = project.projectMemory || {};
    const currentProfile = currentMemory.profileJson || {};
    const currentPreferences = currentMemory.preferencesJson || {};

    const updatedMemory = await api.request(`/projects/${project.id}/memory`, {
      method: "PATCH",
      body: JSON.stringify({
        profileJson: currentProfile,
        preferencesJson: {
          ...currentPreferences,
          mcpAdapterIds: adapterIds,
        },
        projectDecisionsJson: currentMemory.projectDecisionsJson || [],
        knowledgeJson: currentMemory.knowledgeJson || [],
      }),
    });

    state.projects = state.projects.map((item) => (
      item.id === project.id ? { ...item, projectMemory: updatedMemory } : item
    ));
    ctx.renderer.renderProjectDetail();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner(successMessage, "success");
    return updatedMemory;
  }

  function readText(id) {
    const node = el(id);
    return node ? node.value.trim() : "";
  }

  function parseJsonObjectField(id, fieldName) {
    const text = readText(id);
    if (!text) {
      return {};
    }

    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`${fieldName} must be a JSON object.`);
    }

    return value;
  }

  function parseJsonArrayField(id, fieldName) {
    const text = readText(id);
    if (!text) {
      return [];
    }

    const value = JSON.parse(text);
    if (!Array.isArray(value)) {
      throw new Error(`${fieldName} must be a JSON array.`);
    }

    return value;
  }

  function restartBranchPolling() {
    if (branchPollTimer) {
      clearInterval(branchPollTimer);
      branchPollTimer = null;
    }

    if (!state.selectedBranchId) {
      return;
    }

    const hasActiveRun = () => state.runs.some((run) => run.status === "queued" || run.status === "running")
      || state.composerState.mode === "queued"
      || state.composerState.mode === "running";

    // Fast polling (1.2s) when run is active, slow polling (3s) always when branch is selected.
    // Slow polling catches scheduler messages and external updates without manual refresh.
    branchPollTimer = setInterval(() => {
      refreshBranchScope({ silent: true }).catch((error) => {
        ctx.renderer.setBanner(error.message || "Polling failed");
      });
    }, hasActiveRun() ? 1200 : 3000);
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

  async function deleteChat(chatId) {
    await api.request(`/chats/${chatId}`, { method: "DELETE" });
    state.chats = state.chats.filter((item) => item.id !== chatId);
    if (state.selectedChatId === chatId) {
      state.selectedChatId = state.chats[0]?.id || null;
      state.selectedBranchId = null;
      state.branches = [];
      state.messages = [];
    }
    ctx.renderer.renderChats();
    ctx.renderer.renderBranches();
    ctx.renderer.setBanner("Чат удалён.", "success");
  }

  async function deleteBranch(branchId) {
    await api.request(`/branches/${branchId}`, { method: "DELETE" });
    state.branches = state.branches.filter((item) => item.id !== branchId);
    if (state.selectedBranchId === branchId) {
      state.selectedBranchId = state.branches[0]?.id || null;
      state.messages = [];
    }
    ctx.renderer.renderBranches();
    ctx.renderer.setBanner("Ветка удалена.", "success");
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

  async function deleteWorkspaceFile(projectId, filePath) {
    await api.request(`/projects/${projectId}/workspace/file?path=${encodeURIComponent(filePath)}`, {
      method: "DELETE",
    });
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
      : JSON.stringify(getProjectManualMcpServers(project), null, 2);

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
    const originalServer = originalName
      ? getProjectMcpServers(project).find((item) => item.name === originalName) || null
      : null;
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

    if (originalServer?.sourceType === "adapter") {
      throw new Error("Generated adapter server is read-only here. Edit the adapter instead.");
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

    const existingServers = getProjectManualMcpServers(project);
    const allServers = getProjectMcpServers(project);
    const hasDuplicate = allServers.some((item) => item.name === name && item.name !== originalName);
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

  async function saveGeneratedMcpServerSettings(serverName) {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const generatedServer = getProjectMcpServers(project).find((item) => item.name === serverName);
    if (!generatedServer || generatedServer.sourceType !== "adapter" || !generatedServer.sourceAdapterId) {
      throw new Error("Generated adapter server not found.");
    }

    const adapter = state.mcpAdapters.find((item) => item.id === generatedServer.sourceAdapterId);
    if (!adapter) {
      throw new Error("Source adapter not found.");
    }

    const name = readText("mcp-server-name");
    const enabled = Boolean(el("mcp-server-enabled")?.checked);
    const allowWriteTools = Boolean(el("mcp-server-allow-write")?.checked);

    if (!name) {
      throw new Error("Server name is required.");
    }

    const nextAdapterName = name.startsWith("adapter-") ? name.slice("adapter-".length) : name;
    if (!nextAdapterName.trim()) {
      throw new Error("Adapter name is required.");
    }

    const savedAdapter = await api.request(`/mcp-adapters/${adapter.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: nextAdapterName.trim(),
        kind: adapter.kind,
        status: enabled ? "ready" : "paused",
        baseUrl: adapter.baseUrl,
        schemaUrl: adapter.schemaUrl,
        authType: adapter.authType,
        headersJson: adapter.headersJson || {},
        settingsJson: adapter.settingsJson || {},
        readOnly: !allowWriteTools,
        notes: adapter.notes || "",
      }),
    });

    state.mcpAdapters = state.mcpAdapters.map((item) => (item.id === savedAdapter.id ? savedAdapter : item));
    await loadProjects();
    const nextServerName = `adapter-${sanitizeAdapterServerName(savedAdapter.name)}`;
    ctx.renderer.openSlidePanel("mcp-server-settings", { serverName: nextServerName });
    ctx.renderer.setBanner("Generated MCP server settings saved through adapter.", "success");
  }

  async function deleteMcpServer(serverName) {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const server = getProjectMcpServers(project).find((item) => item.name === serverName);
    if (server?.sourceType === "adapter") {
      throw new Error("Generated adapter server cannot be deleted here. Detach or delete the adapter instead.");
    }

    const nextServers = getProjectManualMcpServers(project).filter((item) => item.name !== serverName);
    await saveProjectMcpServers(nextServers, "MCP server deleted.");
    ctx.renderer.openSlidePanel("mcp-servers");
  }

  async function toggleMcpServerEnabled(serverName) {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const server = getProjectMcpServers(project).find((item) => item.name === serverName);
    if (server?.sourceType === "adapter") {
      throw new Error("Generated adapter server is managed by its adapter and runtime layer.");
    }

    const nextServers = getProjectManualMcpServers(project).map((item) => (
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

  async function loadMcpAdapters() {
    const response = await api.request("/mcp-adapters");
    state.mcpAdapters = response.items || [];
  }

  async function saveMcpAdapterSettings() {
    const payload = state.slidePanel.payload || {};
    const adapterId = String(payload.adapterId || "").trim();
    const name = readText("mcp-adapter-name");
    const kind = el("mcp-adapter-kind").value;
    const status = el("mcp-adapter-status").value;
    const baseUrl = readText("mcp-adapter-base-url");
    const schemaUrl = readText("mcp-adapter-schema-url");
    const authType = el("mcp-adapter-auth-type").value;
    const managerEndpoint = readText("mcp-adapter-manager-endpoint");
    const portainerUrl = readText("mcp-adapter-portainer-url");
    const portainerEnvironmentId = readText("mcp-adapter-portainer-environment-id");
    const portainerGatewayApiVersion = readText("mcp-adapter-portainer-gateway-api-version");
    const portainerUseGateway = Boolean(el("mcp-adapter-portainer-use-gateway")?.checked);
    const portainerAuthMode = el("mcp-adapter-portainer-auth-mode")?.value || "headers-only";
    const portainerApiKey = readText("mcp-adapter-portainer-api-key");
    const portainerBearerToken = readText("mcp-adapter-portainer-bearer-token");
    const apiVersion = readText("mcp-adapter-api-version");
    const tlsMode = el("mcp-adapter-portainer-tls-mode")?.value || el("mcp-adapter-tls-mode")?.value || "https";
    const tlsCertPath = readText("mcp-adapter-portainer-tls-cert-path") || readText("mcp-adapter-tls-cert-path");
    const tlsKeyPath = readText("mcp-adapter-portainer-tls-key-path") || readText("mcp-adapter-tls-key-path");
    const tlsCaPath = readText("mcp-adapter-portainer-tls-ca-path") || readText("mcp-adapter-tls-ca-path");
    const tlsServerName = readText("mcp-adapter-portainer-tls-server-name") || readText("mcp-adapter-tls-server-name");
    const tavilyApiKey = readText("mcp-adapter-tavily-api-key");
    const notes = readText("mcp-adapter-notes");
    const readOnly = Boolean(el("mcp-adapter-read-only")?.checked);
    const attached = Boolean(el("mcp-adapter-attached")?.checked);

    if (!name) {
      throw new Error("Adapter name is required.");
    }

    if (kind === "docker-swarm" && tlsMode === "mtls_external" && (!tlsCertPath || !tlsKeyPath)) {
      throw new Error("TLS cert path and key path are required for mtls_external.");
    }

    if (kind === "portainer" && !portainerUrl && !baseUrl) {
      throw new Error("Portainer URL is required.");
    }

    if (kind === "portainer" && portainerUseGateway && !portainerEnvironmentId) {
      throw new Error("Environment ID is required when Docker gateway tools are enabled.");
    }

    if (kind === "portainer" && tlsMode === "mtls_external" && (!tlsCertPath || !tlsKeyPath)) {
      throw new Error("TLS cert path and key path are required for mtls_external.");
    }

    if (kind === "portainer" && portainerAuthMode === "x-api-key" && !portainerApiKey) {
      throw new Error("Portainer API key is required for X-API-Key auth mode.");
    }

    if (kind === "portainer" && portainerAuthMode === "bearer" && !portainerBearerToken) {
      throw new Error("Bearer token is required for Bearer auth mode.");
    }

    let headers = {};
    const headersText = readText("mcp-adapter-headers");
    if (headersText) {
      headers = JSON.parse(headersText);
      if (!headers || typeof headers !== "object" || Array.isArray(headers)) {
        throw new Error("Headers must be a JSON object.");
      }
    }

    if (kind === "portainer") {
      if (portainerAuthMode === "x-api-key") {
        headers["X-API-Key"] = portainerApiKey;
        delete headers.Authorization;
      } else if (portainerAuthMode === "bearer") {
        headers.Authorization = `Bearer ${portainerBearerToken}`;
        delete headers["X-API-Key"];
      }
    }

    if (kind === "tavily" && tavilyApiKey) {
      headers.Authorization = `Bearer ${tavilyApiKey}`;
    }

    const body = {
      name,
      kind,
      status,
      baseUrl: kind === "docker-swarm"
        ? managerEndpoint || baseUrl
        : kind === "portainer"
          ? portainerUrl || baseUrl
          : kind === "tavily"
            ? "https://api.tavily.com"
            : baseUrl,
      schemaUrl,
      authType,
      readOnly,
      headersJson: headers,
      settingsJson: kind === "docker-swarm"
        ? {
            managerEndpoint: managerEndpoint || baseUrl,
            apiVersion,
            tlsMode,
            tlsCertPath,
            tlsKeyPath,
            tlsCaPath,
            tlsServerName,
          }
        : kind === "portainer"
          ? {
              portainerUrl: portainerUrl || baseUrl,
              portainerEnvironmentId,
              portainerUseGateway,
              portainerGatewayApiVersion,
              portainerAuthMode,
              portainerApiKey,
              portainerBearerToken,
              tlsMode,
              tlsCertPath,
              tlsKeyPath,
              tlsCaPath,
              tlsServerName,
            }
          : {},
      notes,
    };

    let savedAdapter;
    if (adapterId) {
      savedAdapter = await api.request(`/mcp-adapters/${adapterId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      state.mcpAdapters = state.mcpAdapters.map((item) => (item.id === savedAdapter.id ? savedAdapter : item));
    } else {
      savedAdapter = await api.request("/mcp-adapters", {
        method: "POST",
        body: JSON.stringify(body),
      });
      state.mcpAdapters = [savedAdapter, ...state.mcpAdapters];
    }

    const project = getSelectedProject();
    if (project) {
      const currentIds = getProjectMcpAdapterIds(project);
      const nextIds = attached
        ? Array.from(new Set(currentIds.concat(savedAdapter.id)))
        : currentIds.filter((item) => item !== savedAdapter.id);

      if (nextIds.length !== currentIds.length || nextIds.some((item, index) => item !== currentIds[index])) {
        await saveProjectMcpAdapterIds(nextIds, adapterId ? "MCP adapter updated." : "MCP adapter created.");
      } else {
        ctx.renderer.renderSlidePanel();
        ctx.renderer.setBanner(adapterId ? "MCP adapter updated." : "MCP adapter created.", "success");
      }
    } else {
      ctx.renderer.renderSlidePanel();
      ctx.renderer.setBanner(adapterId ? "MCP adapter updated." : "MCP adapter created.", "success");
    }

    ctx.renderer.openSlidePanel("mcp-adapters");
  }

  async function toggleMcpAdapterAttached(adapterId) {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const currentIds = getProjectMcpAdapterIds(project);
    const nextIds = currentIds.includes(adapterId)
      ? currentIds.filter((item) => item !== adapterId)
      : currentIds.concat(adapterId);

    await saveProjectMcpAdapterIds(nextIds, "Adapter project binding updated.");
  }

  async function deleteMcpAdapter(adapterId) {
    await api.request(`/mcp-adapters/${adapterId}`, {
      method: "DELETE",
    });
    state.mcpAdapters = state.mcpAdapters.filter((item) => item.id !== adapterId);
    const project = getSelectedProject();
    if (project && getProjectMcpAdapterIds(project).includes(adapterId)) {
      await saveProjectMcpAdapterIds(getProjectMcpAdapterIds(project).filter((item) => item !== adapterId), "MCP adapter deleted.");
      return;
    }
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner("MCP adapter deleted.", "success");
    ctx.renderer.openSlidePanel("mcp-adapters");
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

  async function loadTaskWorkflows(projectId = state.selectedProjectId) {
    if (!projectId) {
      state.taskWorkflows = [];
      return;
    }

    const response = await api.request(`/task-workflows?projectId=${encodeURIComponent(projectId)}`);
    state.taskWorkflows = response.items || [];
  }

  async function loadTaskWorkflowDefinition(workflowId) {
    if (!workflowId) {
      throw new Error("Workflow is not selected.");
    }

    const definition = await api.request(`/task-workflows/${workflowId}`);
    state.taskWorkflows = [
      definition,
      ...state.taskWorkflows.filter((item) => item.id !== definition.id),
    ];
    return definition;
  }

  async function loadTaskWorkflowExecutions(workflowId, options = {}) {
    const { render = true } = options;
    if (!workflowId) {
      return [];
    }

    const response = await api.request(`/task-workflows/${workflowId}/executions`);
    state.taskWorkflowExecutions = {
      ...state.taskWorkflowExecutions,
      [workflowId]: response.items || [],
    };

    if (render) {
      ctx.renderer.renderWorkspacePanel();
      ctx.renderer.renderSlidePanel();
    }

    return response.items || [];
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
      state.taskWorkflows = [];
      state.taskWorkflowExecutions = {};
      ctx.renderer.renderChats();
      ctx.renderer.renderBranches();
      ctx.renderer.renderMessages();
      ctx.renderer.renderRuns();
      ctx.renderer.renderWorkspacePanel();
      ctx.renderer.renderComposerStatus();
      return;
    }

    await loadWorkspaceTree();
    await loadTaskWorkflows(state.selectedProjectId);
    const selectedProject = getSelectedProject();
    if (selectedProject?.activeTaskWorkflowDefinition?.id) {
      await loadTaskWorkflowExecutions(selectedProject.activeTaskWorkflowDefinition.id, { render: false });
    }
    const [chatsResponse, jobsResponse] = await Promise.all([
      api.request(`/chats?projectId=${state.selectedProjectId}`),
      api.request(`/scheduled-jobs?projectId=${state.selectedProjectId}`).catch(() => ({ items: [] })),
    ]);
    state.chats = chatsResponse.items || [];
    state.scheduledJobs = jobsResponse.items || [];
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

  async function focusComposer() {
    const input = el("message-input");
    if (input) {
      input.focus();
    }
  }

  async function submitTaskWorkflowUserInput(executionId, options = {}) {
    const contentText = readText(options.inputId || "task-workflow-user-input");
    if (!executionId) {
      throw new Error("Workflow execution is not selected.");
    }
    if (!contentText) {
      throw new Error("User input text is required.");
    }

    await api.request(`/task-workflows/executions/${executionId}/submit-input`, {
      method: "POST",
      body: JSON.stringify({
        contentText,
        expectedAction: options.expectedAction || "agent_execute",
      }),
    });

    const workflowId = String(options.workflowId || state.slidePanel.payload?.workflowId || "").trim();

    if (el(options.inputId || "task-workflow-user-input")) {
      el(options.inputId || "task-workflow-user-input").value = "";
    }

    await refreshProjectScope();
    if (state.selectedChatId) {
      await refreshChatScope();
    }
    if (state.selectedBranchId) {
      await refreshBranchScope();
    }
    await refreshTaskWorkflowEditorIfOpen(workflowId);
    ctx.renderer.setComposerState("queued", "User input delivered. Starting continuation run...");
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

    const [messagesResponse, runsResponse, tasksResponse, branch, jobsResponse] = await Promise.all([
      api.request(`/messages?branchId=${state.selectedBranchId}`),
      api.request(`/runs?branchId=${state.selectedBranchId}`),
      api.request(`/tasks?branchId=${state.selectedBranchId}`),
      api.request(`/branches/${state.selectedBranchId}`),
      state.selectedProjectId
        ? api.request(`/scheduled-jobs?projectId=${state.selectedProjectId}`).catch(() => null)
        : Promise.resolve(null),
    ]);

    state.messages = messagesResponse.items || [];
    state.runs = runsResponse.items || [];
    state.tasks = tasksResponse.items || [];
    state.branches = state.branches.map((item) => (item.id === branch.id ? branch : item));
    if (jobsResponse) state.scheduledJobs = jobsResponse.items || [];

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
      // Run just finished — refresh workspace tree so new files appear immediately
      loadWorkspaceTree().then(() => ctx.renderer.renderWorkspacePanel()).catch(() => {});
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

      await api.request("/branches", {
        method: "POST",
        body: JSON.stringify({ chatId: chat.id, title: "main" }),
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

  async function createTaskWorkflowDefinition() {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const workflow = await api.request("/task-workflows", {
      method: "POST",
      body: JSON.stringify({
        projectId: project.id,
        name: `Lifecycle ${state.taskWorkflows.length + 1}`,
        slug: `lifecycle-${state.taskWorkflows.length + 1}`,
        description: "Editable task lifecycle workflow.",
        graphJson: buildDefaultTaskWorkflowGraph(),
        topLevelStateMapJson: defaultTaskWorkflowStateMap(),
      }),
    });

    await loadTaskWorkflows(project.id);
    state.taskWorkflowExecutions = {
      ...state.taskWorkflowExecutions,
      [workflow.id]: [],
    };
    ctx.renderer.renderWorkspacePanel();
    await openTaskWorkflowEditor(workflow.id);
    ctx.renderer.setBanner("Task lifecycle workflow created.", "success");
  }

  async function openTaskWorkflowEditor(workflowId) {
    if (!workflowId) {
      throw new Error("Workflow is not selected.");
    }
    const projectId = String(state.selectedProjectId || "").trim();
    const nextUrl = `/workflow-builder.html?workflowId=${encodeURIComponent(workflowId)}${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`;
    window.location.href = nextUrl;
  }

  async function refreshTaskWorkflowEditorIfOpen(workflowId) {
    if (
      !workflowId
      || !state.slidePanel.open
      || state.slidePanel.kind !== "task-workflow-editor"
      || state.slidePanel.payload?.workflowId !== workflowId
    ) {
      return;
    }

    await loadTaskWorkflowDefinition(workflowId);
    try {
      await loadTaskWorkflowExecutions(workflowId, { render: false });
    } catch (error) {
      ctx.renderer.setBanner(error.message || "Failed to load workflow executions.");
    }
    ctx.renderer.openSlidePanel("task-workflow-editor", { workflowId, loading: false });
  }

  async function saveTaskWorkflowDefinition() {
    const payload = state.slidePanel.payload || {};
    const workflowId = String(payload.workflowId || "").trim();
    if (!workflowId) {
      throw new Error("Workflow is not selected.");
    }

    const name = readText("task-workflow-name");
    const slug = readText("task-workflow-slug");
    if (name.length < 2 || slug.length < 2) {
      throw new Error("Workflow name and slug must be at least 2 characters.");
    }

    const nodes = parseJsonArrayField("task-workflow-nodes", "Nodes");
    const edges = parseJsonArrayField("task-workflow-edges", "Edges");
    const meta = parseJsonObjectField("task-workflow-graph-meta", "Graph meta");
    const topLevelStateMapJson = parseJsonObjectField("task-workflow-state-map", "State map");

    const graphJson = {
      ...meta,
      nodes,
      edges,
    };
    const validationErrors = validateTaskWorkflowDefinition(graphJson, topLevelStateMapJson);
    if (validationErrors.length) {
      throw new Error(validationErrors[0]);
    }

    await api.request(`/task-workflows/${workflowId}`, {
      method: "PATCH",
      body: JSON.stringify({
        name,
        slug,
        description: readText("task-workflow-description"),
        graphJson,
        topLevelStateMapJson,
      }),
    });

    await loadTaskWorkflows();
    await loadProjects();
    await refreshTaskWorkflowEditorIfOpen(workflowId);
    ctx.renderer.renderProjectDetail();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner("Task lifecycle workflow saved.", "success");
  }

  async function publishTaskWorkflowDefinition(workflowId) {
    await api.request(`/task-workflows/${workflowId}/publish`, {
      method: "POST",
    });

    await loadTaskWorkflows();
    await loadProjects();
    await refreshTaskWorkflowEditorIfOpen(workflowId);
    ctx.renderer.renderProjectDetail();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner("Workflow version published.", "success");
  }

  async function deleteTaskWorkflowDefinition(workflowId) {
    await api.request(`/task-workflows/${workflowId}`, { method: "DELETE" });
    state.taskWorkflows = state.taskWorkflows.filter((item) => item.id !== workflowId);
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.setBanner("Workflow deleted.", "success");
  }

  async function assignTaskWorkflowDefinition(workflowId) {
    const project = getSelectedProject();
    if (!project) {
      throw new Error("Select a project first.");
    }

    const updatedProject = await api.request(`/task-workflows/${workflowId}/assign`, {
      method: "POST",
      body: JSON.stringify({
        projectId: project.id,
      }),
    });

    state.projects = state.projects.map((item) => (item.id === updatedProject.id ? updatedProject : item));
    await loadTaskWorkflows(project.id);
    await refreshTaskWorkflowEditorIfOpen(workflowId);
    ctx.renderer.renderProjectDetail();
    ctx.renderer.renderWorkspacePanel();
    ctx.renderer.renderSlidePanel();
    ctx.renderer.setBanner("Workflow assigned to project.", "success");
  }

  return {
    assignTaskWorkflowDefinition,
    deleteTaskWorkflowDefinition,
    confirmTaskPlan,
    createBranch,
    createChat,
    createChatFromMessage,
    createProject,
    createRun,
    createTaskWorkflowDefinition,
    deleteChat,
    deleteBranch,
    deleteMcpAdapter,
    deleteMcpServer,
    deleteMessage,
    focusComposer,
    loadMcpAdapters,
    loadMcpServerCatalog,
    loadProjects,
    deleteWorkspaceFile,
    loadWorkspaceTree,
    loadTaskWorkflowDefinition,
    loadTaskWorkflowExecutions,
    loadTaskWorkflows,
    loadUserProfiles,
    openTaskWorkflowEditor,
    openCreateProjectPrompt,
    openFilePreview,
    pauseTask,
    refreshBranchScope,
    refreshChatScope,
    refreshProjectScope,
    renameBranch,
    resumeTask,
    saveMcpAdapterSettings,
    saveGeneratedMcpServerSettings,
    saveProjectMemory,
    saveMcpServerSettings,
    saveProjectSettings,
    saveTaskWorkflowDefinition,
    submitTaskWorkflowUserInput,
    saveUserProfile,
    sendMessage,
    publishTaskWorkflowDefinition,
    toggleMcpAdapterAttached,
    testMcpServer,
    toggleMcpServerEnabled,
    updateTaskStage,
  };
}
