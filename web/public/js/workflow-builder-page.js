import { createApi } from "./api.js";
import {
  apiBaseUrl,
  defaultTaskWorkflowStateMap,
  validateTaskWorkflowDefinition,
} from "./state.js";

const api = createApi(apiBaseUrl);
const params = new URLSearchParams(window.location.search);
const workflowId = String(params.get("workflowId") || "").trim();
const projectId = String(params.get("projectId") || "").trim();

const pageState = {
  definition: null,
  graph: null,
  stateMap: null,
  validation: {
    issues: [],
    issueCount: 0,
    canPublish: true,
  },
  mcp: {
    servers: [],
    catalogs: {},
  },
};

function el(id) {
  return document.getElementById(id);
}

function setBanner(message = "", type = "error") {
  const node = el("workflow-screen-banner");
  if (!message) {
    node.className = "banner";
    node.textContent = "";
    return;
  }

  node.className = `banner ${type}`;
  node.textContent = message;
}

function editableVersion(definition) {
  const activeVersion = definition?.activeVersion || null;
  const versions = Array.isArray(definition?.versions) ? definition.versions : [];
  return versions.find((item) => item.status === "draft") || activeVersion || versions[0] || null;
}

function json(value, fallback) {
  return JSON.stringify(value ?? fallback, null, 2);
}

function parseJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function getProjectMcpServers(project) {
  const servers = project?.projectMemory?.preferencesJson?.mcpServers;
  return Array.isArray(servers) ? servers : [];
}

function readEditorState() {
  const nodes = parseJson(el("workflow-screen-nodes").value || "[]", []);
  const edges = parseJson(el("workflow-screen-edges").value || "[]", []);
  const meta = parseJson(el("workflow-screen-graph-meta").value || "{}", {});
  const stateMap = parseJson(el("workflow-screen-state-map").value || "{}", defaultTaskWorkflowStateMap());

  return {
    graph: {
      ...meta,
      nodes,
      edges,
    },
    stateMap,
  };
}

function renderValidation() {
  const { graph, stateMap } = readEditorState();
  const baseErrors = validateTaskWorkflowDefinition(graph, stateMap);
  const visualIssues = Array.isArray(pageState.validation?.issues)
    ? pageState.validation.issues.map((issue) => `[${issue.scope}:${issue.key}] ${issue.message}`)
    : [];
  const errors = Array.from(new Set(baseErrors.concat(visualIssues)));
  el("workflow-screen-preview").value = json(graph, {});
  el("workflow-screen-validation").innerHTML = errors.length
    ? `<div class="hint" style="color: var(--danger);">${errors.join("<br />")}</div>`
    : '<div class="hint" style="color: var(--success);">Workflow graph validation passed.</div>';
  updateActionState();
}

function updateActionState() {
  const publishButton = el("workflow-screen-publish");
  const hasIssues = pageState.validation?.canPublish === false;
  publishButton.disabled = hasIssues;
  publishButton.title = hasIssues ? "Fix workflow issues before publish." : "";
}

function mountBuilder() {
  const builder = window.TaskWorkflowVisualBuilder;
  if (!builder || typeof builder.mount !== "function") {
    el("workflow-screen-builder").innerHTML = '<div class="hint">Visual builder bundle is unavailable.</div>';
    return;
  }

  const { graph, stateMap } = readEditorState();
  builder.mount({
    element: el("workflow-screen-builder"),
    graph,
    stateMap,
    mcp: pageState.mcp,
    onGraphChange: ({ nodes, edges, stateMap: nextStateMap }) => {
      el("workflow-screen-nodes").value = json(nodes, []);
      el("workflow-screen-edges").value = json(edges, []);
      el("workflow-screen-state-map").value = json(nextStateMap || stateMap, defaultTaskWorkflowStateMap());
      renderValidation();
    },
    onValidationChange: (validation) => {
      pageState.validation = validation || { issues: [], issueCount: 0, canPublish: true };
      renderValidation();
    },
    onSelectionChange: () => {},
  });
}

async function loadProjectMcpData() {
  if (!projectId) {
    pageState.mcp = { servers: [], catalogs: {} };
    return;
  }

  const project = await api.request(`/projects/${projectId}`);
  const servers = getProjectMcpServers(project).filter((server) => server?.enabled !== false);
  const catalogs = {};

  await Promise.all(servers.map(async (server) => {
    const serverName = String(server?.name || "").trim();
    if (!serverName) {
      return;
    }

    try {
      const catalog = await api.request(`/projects/${projectId}/mcp/servers/${encodeURIComponent(serverName)}/catalog`);
      catalogs[serverName] = Array.isArray(catalog?.tools) ? catalog.tools : [];
    } catch (_error) {
      catalogs[serverName] = [];
    }
  }));

  pageState.mcp = {
    servers: servers.map((server) => ({
      name: String(server?.name || ""),
      enabled: server?.enabled !== false,
      allowWriteTools: Boolean(server?.allowWriteTools),
      transport: String(server?.transport || ""),
    })),
    catalogs,
  };
}

async function loadWorkflow() {
  if (!workflowId) {
    throw new Error("workflowId is required.");
  }

  const [definition] = await Promise.all([
    api.request(`/task-workflows/${workflowId}`),
    loadProjectMcpData(),
  ]);
  pageState.definition = definition;
  const version = editableVersion(definition);
  const graph = version?.graphJson && typeof version.graphJson === "object"
    ? version.graphJson
    : {};
  const stateMap = version?.topLevelStateMapJson && typeof version.topLevelStateMapJson === "object"
    ? version.topLevelStateMapJson
    : defaultTaskWorkflowStateMap();

  pageState.graph = graph;
  pageState.stateMap = stateMap;

  el("workflow-screen-title").textContent = definition.name || "Workflow";
  el("workflow-screen-name").value = definition.name || "";
  el("workflow-screen-slug").value = definition.slug || "";
  el("workflow-screen-description").value = definition.description || "";
  el("workflow-screen-graph-meta").value = json(
    Object.fromEntries(Object.entries(graph).filter(([key]) => key !== "nodes" && key !== "edges")),
    { version: 1, startNodeKey: "start" }
  );
  el("workflow-screen-nodes").value = json(graph.nodes || [], []);
  el("workflow-screen-edges").value = json(graph.edges || [], []);
  el("workflow-screen-state-map").value = json(stateMap, defaultTaskWorkflowStateMap());

  renderValidation();
  mountBuilder();
}

async function saveWorkflow() {
  const name = el("workflow-screen-name").value.trim();
  const slug = el("workflow-screen-slug").value.trim();
  if (name.length < 2 || slug.length < 2) {
    throw new Error("Workflow name and slug must be at least 2 characters.");
  }

  const { graph, stateMap } = readEditorState();
  const errors = validateTaskWorkflowDefinition(graph, stateMap);
  if (errors.length) {
    throw new Error(errors[0]);
  }

  await api.request(`/task-workflows/${workflowId}`, {
    method: "PATCH",
    body: JSON.stringify({
      name,
      slug,
      description: el("workflow-screen-description").value.trim(),
      graphJson: graph,
      topLevelStateMapJson: stateMap,
    }),
  });

  setBanner("Task lifecycle workflow saved.", "success");
  await loadWorkflow();
}

async function publishWorkflow() {
  if (pageState.validation?.canPublish === false) {
    throw new Error("Fix workflow issues before publish.");
  }
  await api.request(`/task-workflows/${workflowId}/publish`, {
    method: "POST",
  });
  setBanner("Workflow published.", "success");
  await loadWorkflow();
}

async function assignWorkflow() {
  if (!projectId) {
    throw new Error("projectId is required for assign.");
  }

  await api.request(`/task-workflows/${workflowId}/assign`, {
    method: "POST",
    body: JSON.stringify({ projectId }),
  });
  setBanner("Workflow assigned to project.", "success");
}

function backToWorkspace() {
  window.location.href = "/";
}

function bind() {
  el("workflow-screen-back").addEventListener("click", backToWorkspace);
  el("workflow-screen-save").addEventListener("click", () => run(saveWorkflow));
  el("workflow-screen-publish").addEventListener("click", () => run(publishWorkflow));
  el("workflow-screen-assign").addEventListener("click", () => run(assignWorkflow));
  ["workflow-screen-nodes", "workflow-screen-edges", "workflow-screen-state-map", "workflow-screen-graph-meta"].forEach((id) => {
    el(id).addEventListener("input", () => {
      renderValidation();
      mountBuilder();
    });
  });
}

async function run(task) {
  try {
    setBanner("");
    await task();
  } catch (error) {
    setBanner(error.message || "Unknown workflow builder error");
  }
}

bind();
updateActionState();
run(loadWorkflow);
