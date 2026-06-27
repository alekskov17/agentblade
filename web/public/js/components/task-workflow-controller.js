import { escapeHtml } from "../utils.js";

export function createTaskWorkflowController({
  ctx,
  state,
  el,
  defaultTaskWorkflowStateMap,
  validateTaskWorkflowDefinition,
}) {
  let destroyVisualBuilder = null;

  function jsonText(value, fallback) {
    return JSON.stringify(value ?? fallback, null, 2);
  }

  function unmountTaskWorkflowVisualBuilder() {
    if (typeof destroyVisualBuilder === "function") {
      destroyVisualBuilder();
      destroyVisualBuilder = null;
    }
  }

  function getWorkflowEditorModel(definition) {
    const activeVersion = definition?.activeVersion || null;
    const versions = Array.isArray(definition?.versions) ? definition.versions : [];
    const draftVersion = versions.find((item) => item.status === "draft") || null;
    const editableVersion = draftVersion || activeVersion || versions[0] || null;
    const graph = editableVersion?.graphJson && typeof editableVersion.graphJson === "object"
      ? editableVersion.graphJson
      : {};
    const stateMap = editableVersion?.topLevelStateMapJson && typeof editableVersion.topLevelStateMapJson === "object"
      ? editableVersion.topLevelStateMapJson
      : defaultTaskWorkflowStateMap();

    return {
      editableVersion,
      graph,
      stateMap,
      nodes: Array.isArray(graph.nodes) ? graph.nodes : [],
      edges: Array.isArray(graph.edges) ? graph.edges : [],
      meta: Object.fromEntries(
        Object.entries(graph).filter(([key]) => key !== "nodes" && key !== "edges")
      ),
    };
  }

  function workflowStatusLabel(definition) {
    if (definition?.project?.activeTaskWorkflowDefinitionId === definition?.id) {
      return "active in project";
    }
    if (definition?.status === "active") {
      return "published";
    }
    return definition?.status || "draft";
  }

  function workflowBadgeClass(definition) {
    if (definition?.project?.activeTaskWorkflowDefinitionId === definition?.id) {
      return "enabled";
    }
    if (definition?.status === "active") {
      return "write";
    }
    return "disabled";
  }

  function workflowExecutionBadgeClass(execution) {
    if (execution?.status === "completed") {
      return "enabled";
    }
    if (execution?.status === "waiting") {
      return "write";
    }
    if (execution?.status === "failed") {
      return "disabled";
    }
    return "";
  }

  function workflowNodeTypeOptions() {
    return [
      "start",
      "llm_prompt",
      "validation_stage",
      "condition",
      "set_task_state",
      "mcp_tool",
      "subagent",
      "agent_loop",
      "user_input",
      "finish",
    ];
  }

  function workflowStageOptions() {
    return ["planning", "execution", "validation", "done", "blocked", "paused", "failed"];
  }

  function workflowStateMapStages() {
    return ["planning", "execution", "validation", "done"];
  }

  function safeParseJson(value, fallback) {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }

  function readWorkflowEditorGraph() {
    const nodes = safeParseJson(el("task-workflow-nodes")?.value || "[]", []);
    const edges = safeParseJson(el("task-workflow-edges")?.value || "[]", []);
    const meta = safeParseJson(el("task-workflow-graph-meta")?.value || "{}", {});
    const stateMap = safeParseJson(el("task-workflow-state-map")?.value || "{}", defaultTaskWorkflowStateMap());

    return {
      graph: {
        ...meta,
        nodes,
        edges,
      },
      stateMap,
    };
  }

  function syncWorkflowBuilderSelection(selection) {
    const nodePicker = el("task-workflow-selected-node-picker");
    const edgePicker = el("task-workflow-selected-edge-picker");

    if (selection?.nodeKey && nodePicker) {
      nodePicker.value = selection.nodeKey;
      nodePicker.dispatchEvent(new Event("change", { bubbles: true }));
    }

    if (selection?.edgeKey && edgePicker) {
      edgePicker.value = selection.edgeKey;
      edgePicker.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function mountTaskWorkflowVisualBuilder() {
    unmountTaskWorkflowVisualBuilder();

    const host = el("task-workflow-visual-builder");
    const nodesField = el("task-workflow-nodes");
    const edgesField = el("task-workflow-edges");
    const stateMapField = el("task-workflow-state-map");
    const builder = window.TaskWorkflowVisualBuilder;

    if (!host || !nodesField || !edgesField || !stateMapField) {
      return;
    }

    if (!builder || typeof builder.mount !== "function") {
      host.innerHTML = '<div class="mini-card"><div class="item-title">Visual builder is unavailable</div><div class="hint" style="margin-top: 4px;">Build `/assets/task-workflow-builder.js`, then reload the page.</div></div>';
      return;
    }

    let internalUpdate = false;

    const renderBuilder = () => {
      if (internalUpdate) {
        return;
      }

      const { graph, stateMap } = readWorkflowEditorGraph();
      builder.mount({
        element: host,
        graph,
        stateMap,
        onGraphChange: ({ nodes, edges, stateMap: nextStateMap }) => {
          internalUpdate = true;
          nodesField.value = JSON.stringify(nodes, null, 2);
          edgesField.value = JSON.stringify(edges, null, 2);
          if (nextStateMap && typeof nextStateMap === "object") {
            stateMapField.value = JSON.stringify(nextStateMap, null, 2);
          }
          nodesField.dispatchEvent(new Event("input", { bubbles: true }));
          edgesField.dispatchEvent(new Event("input", { bubbles: true }));
          stateMapField.dispatchEvent(new Event("input", { bubbles: true }));
          queueMicrotask(() => {
            internalUpdate = false;
          });
        },
        onSelectionChange: syncWorkflowBuilderSelection,
      });
    };

    nodesField.addEventListener("input", renderBuilder);
    edgesField.addEventListener("input", renderBuilder);
    stateMapField.addEventListener("input", renderBuilder);
    renderBuilder();

    destroyVisualBuilder = () => {
      nodesField.removeEventListener("input", renderBuilder);
      edgesField.removeEventListener("input", renderBuilder);
      stateMapField.removeEventListener("input", renderBuilder);
      if (typeof builder.unmount === "function") {
        builder.unmount();
      }
    };
  }

  function renderWorkflowNodeInspector(node, nodes) {
    if (!node) {
      return `
        <div class="mini-card">
          <div class="item-title">Node Inspector</div>
          <div class="hint" style="margin-top: 4px;">Select a node to edit its typed fields.</div>
        </div>
      `;
    }

    const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
      ? node.config
      : {};

    const nodeTypeOptions = workflowNodeTypeOptions().map((type) => (
      `<option value="${escapeHtml(type)}"${node.type === type ? " selected" : ""}>${escapeHtml(type)}</option>`
    )).join("");
    const stageOptions = ['<option value="">none</option>', ...workflowStageOptions().map((stage) => (
      `<option value="${escapeHtml(stage)}"${node.stage === stage ? " selected" : ""}>${escapeHtml(stage)}</option>`
    ))].join("");

    const typeSpecific = node.type === "llm_prompt" || node.type === "validation_stage"
      ? `
          <div class="form-grid">
            <div class="section-title">Store Result As</div>
            <input id="task-workflow-node-config-store-as" class="field" value="${escapeHtml(String(config.storeAs || ""))}" placeholder="planResult" />
          </div>
          <div class="form-grid" style="grid-column: 1 / -1;">
            <div class="section-title">Prompt Template</div>
            <textarea id="task-workflow-node-config-prompt" class="textarea" placeholder="Prompt text or instruction">${escapeHtml(String(config.prompt || ""))}</textarea>
          </div>
        `
      : node.type === "condition"
        ? `
            <div class="form-grid">
              <div class="section-title">Condition Path</div>
              <input id="task-workflow-node-config-path" class="field" value="${escapeHtml(String(config.path || ""))}" placeholder="validationResult.decision" />
            </div>
            <div class="form-grid">
              <div class="section-title">Condition Operator</div>
              <input id="task-workflow-node-config-operator" class="field" value="${escapeHtml(String(config.operator || ""))}" placeholder="equals" />
            </div>
            <div class="form-grid" style="grid-column: 1 / -1;">
              <div class="section-title">Expected Value (JSON)</div>
              <textarea id="task-workflow-node-config-value" class="textarea json-textarea" placeholder='"approved"'>${escapeHtml(jsonText(config.value, ""))}</textarea>
            </div>
          `
        : node.type === "set_task_state"
          ? `
              <div class="form-grid">
                <div class="section-title">Task Stage</div>
                <input id="task-workflow-node-config-task-stage" class="field" value="${escapeHtml(String(config.taskStage || ""))}" placeholder="validation" />
              </div>
              <div class="form-grid">
                <div class="section-title">Task Status</div>
                <input id="task-workflow-node-config-task-status" class="field" value="${escapeHtml(String(config.taskStatus || ""))}" placeholder="active" />
              </div>
              <div class="form-grid" style="grid-column: 1 / -1;">
                <div class="section-title">Current Step</div>
                <textarea id="task-workflow-node-config-current-step" class="textarea" placeholder="Task current step">${escapeHtml(String(config.currentStep || ""))}</textarea>
              </div>
            `
          : node.type === "mcp_tool"
            ? `
                <div class="form-grid">
                  <div class="section-title">Server Name</div>
                  <input id="task-workflow-node-config-server-name" class="field" value="${escapeHtml(String(config.serverName || ""))}" placeholder="filesystem" />
                </div>
                <div class="form-grid">
                  <div class="section-title">Tool Name</div>
                  <input id="task-workflow-node-config-tool-name" class="field" value="${escapeHtml(String(config.toolName || ""))}" placeholder="read_file" />
                </div>
                <div class="form-grid">
                  <div class="section-title">Store Result As</div>
                  <input id="task-workflow-node-config-store-as" class="field" value="${escapeHtml(String(config.storeAs || ""))}" placeholder="mcpResult" />
                </div>
                <div class="form-grid" style="grid-column: 1 / -1;">
                  <div class="section-title">Arguments (JSON object)</div>
                  <textarea id="task-workflow-node-config-arguments" class="textarea json-textarea" placeholder='{"path":"README.md"}'>${escapeHtml(jsonText(config.arguments, {}))}</textarea>
                </div>
              `
            : node.type === "subagent"
              ? `
                  <div class="form-grid">
                    <div class="section-title">Store Result As</div>
                    <input id="task-workflow-node-config-store-as" class="field" value="${escapeHtml(String(config.storeAs || ""))}" placeholder="subagentResult" />
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Model</div>
                    <input id="task-workflow-node-config-model" class="field" value="${escapeHtml(String(config.model || ""))}" placeholder="gpt-4.1-mini" />
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Max Output Tokens</div>
                    <input id="task-workflow-node-config-max-output-tokens" class="field" type="number" min="128" max="2000" value="${escapeHtml(String(config.maxOutputTokens || 800))}" />
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Max Subagents Per Run</div>
                    <input id="task-workflow-node-config-max-subagents-per-run" class="field" type="number" min="1" max="5" value="${escapeHtml(String(config.maxSubagentsPerRun || 3))}" />
                  </div>
                  <div class="form-grid" style="grid-column: 1 / -1;">
                    <div class="section-title">Subagent Prompt</div>
                    <textarea id="task-workflow-node-config-prompt" class="textarea" placeholder="Summarize the blocker and propose a minimal fix">${escapeHtml(String(config.prompt || ""))}</textarea>
                  </div>
                  <div class="form-grid" style="grid-column: 1 / -1;">
                    <div class="section-title">Task Context (JSON object with templates)</div>
                    <textarea id="task-workflow-node-config-task" class="textarea json-textarea" placeholder='{"title":"{{workflow.state.taskTitle}}"}'>${escapeHtml(jsonText(config.task, {}))}</textarea>
                  </div>
                  <div class="form-grid" style="grid-column: 1 / -1;">
                    <div class="section-title">Workflow Context (JSON object with templates)</div>
                    <textarea id="task-workflow-node-config-context" class="textarea json-textarea" placeholder='{"plan":"{{workflow.state.planResult}}"}'>${escapeHtml(jsonText(config.context, {}))}</textarea>
                  </div>
                `
            : node.type === "agent_loop"
              ? `
                  <div class="form-grid">
                    <div class="section-title">Store Result As</div>
                    <input id="task-workflow-node-config-store-as" class="field" value="${escapeHtml(String(config.storeAs || ""))}" placeholder="agentLoopResult" />
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Model</div>
                    <input id="task-workflow-node-config-model" class="field" value="${escapeHtml(String(config.model || ""))}" placeholder="gpt-4.1-mini" />
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Max Iterations</div>
                    <input id="task-workflow-node-config-max-iterations" class="field" type="number" min="1" max="10" value="${escapeHtml(String(config.maxIterations || 5))}" />
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Max Output Tokens</div>
                    <input id="task-workflow-node-config-max-output-tokens" class="field" type="number" min="256" max="8192" value="${escapeHtml(String(config.maxOutputTokens || 4096))}" />
                  </div>
                  <div class="form-grid" style="grid-column: 1 / -1;">
                    <div class="section-title">System Prompt</div>
                    <textarea id="task-workflow-node-config-system-prompt" class="textarea" placeholder="You are an autonomous agent. Use tools to complete the task step by step.">${escapeHtml(String(config.systemPrompt || ""))}</textarea>
                  </div>
                  <div class="form-grid" style="grid-column: 1 / -1;">
                    <div class="section-title">Allowed Tools (comma-separated, empty = all)</div>
                    <input id="task-workflow-node-config-tools" class="field" value="${escapeHtml(Array.isArray(config.tools) ? config.tools.join(", ") : String(config.tools || ""))}" placeholder="web_search, browser_open, summarize_messages" />
                    <div class="hint" style="margin-top:4px;">Leave empty to allow all available MCP tools. Use tool names or server/tool format.</div>
                  </div>
                `
            : node.type === "user_input"
              ? `
                  <div class="form-grid" style="grid-column: 1 / -1;">
                    <div class="section-title">Prompt</div>
                    <textarea id="task-workflow-node-config-prompt" class="textarea" placeholder="Ask user for missing input">${escapeHtml(String(config.prompt || ""))}</textarea>
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Expected Action</div>
                    <input id="task-workflow-node-config-expected-action" class="field" value="${escapeHtml(String(config.expectedAction || ""))}" placeholder="user_input_required" />
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Waiting Reason</div>
                    <input id="task-workflow-node-config-waiting-reason" class="field" value="${escapeHtml(String(config.waitingReason || ""))}" placeholder="Workflow waits for user input" />
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Task Stage</div>
                    <input id="task-workflow-node-config-task-stage" class="field" value="${escapeHtml(String(config.taskStage || ""))}" placeholder="blocked" />
                  </div>
                  <div class="form-grid">
                    <div class="section-title">Task Status</div>
                    <input id="task-workflow-node-config-task-status" class="field" value="${escapeHtml(String(config.taskStatus || ""))}" placeholder="blocked" />
                  </div>
                `
              : '<div class="hint">This node type has no typed config fields yet. Use raw JSON below if needed.</div>';

    return `
      <div class="mini-card">
        <div class="item-title">Node Inspector</div>
        <div class="hint" style="margin-top: 4px;">Typed editor for common lifecycle node fields. Raw JSON remains the source of truth.</div>
      </div>
      <div class="panel-grid" style="margin-top: 12px;">
        <div class="form-grid">
          <div class="section-title">Selected Node</div>
          <select id="task-workflow-selected-node" class="select">
            ${nodes.map((item) => `<option value="${escapeHtml(item.key)}"${item.key === node.key ? " selected" : ""}>${escapeHtml(item.key)} · ${escapeHtml(item.type || "type")}</option>`).join("")}
          </select>
        </div>
        <div class="form-grid">
          <div class="section-title">Type</div>
          <select id="task-workflow-node-type" class="select">${nodeTypeOptions}</select>
        </div>
        <div class="form-grid">
          <div class="section-title">Node Key</div>
          <input id="task-workflow-node-key" class="field" value="${escapeHtml(String(node.key || ""))}" />
        </div>
        <div class="form-grid">
          <div class="section-title">Label</div>
          <input id="task-workflow-node-label" class="field" value="${escapeHtml(String(node.label || ""))}" />
        </div>
        <div class="form-grid">
          <div class="section-title">Top Level Stage</div>
          <select id="task-workflow-node-stage" class="select">${stageOptions}</select>
        </div>
        <div class="form-grid" style="grid-column: 1 / -1;">
          ${typeSpecific}
        </div>
      </div>
    `;
  }

  function bindWorkflowStateMapEditor() {
    const selectIds = workflowStateMapStages();
    const applyStateMapToTextarea = () => {
      const stateMap = Object.fromEntries(selectIds
        .map((stage) => [stage, el(`task-workflow-state-map-${stage}`)?.value || ""])
        .filter(([, value]) => value));
      const node = el("task-workflow-state-map");
      if (node) {
        node.value = JSON.stringify(stateMap, null, 2);
        node.dispatchEvent(new Event("input", { bubbles: true }));
      }
    };

    selectIds.forEach((stage) => {
      el(`task-workflow-state-map-${stage}`)?.addEventListener("change", applyStateMapToTextarea);
    });
  }

  function bindWorkflowNodeInspector() {
    const syncNodeInspector = () => {
      const nodes = safeParseJson(el("task-workflow-nodes")?.value || "[]", []);
      const selectedKey = el("task-workflow-selected-node-picker")?.value || "";
      const selectedNode = nodes.find((item) => item.key === selectedKey) || nodes[0] || null;
      const container = el("task-workflow-node-inspector");
      if (!container) {
        return;
      }
      container.innerHTML = renderWorkflowNodeInspector(selectedNode, nodes);
      attachNodeInspectorEvents();
    };

    const applyNodeChangesToTextarea = () => {
      const textNode = el("task-workflow-nodes");
      if (!textNode) {
        return;
      }

      const nodes = safeParseJson(textNode.value || "[]", []);
      const previousSelectedKey = el("task-workflow-selected-node-picker")?.value || "";
      const nodeIndex = nodes.findIndex((item) => item.key === previousSelectedKey);
      if (nodeIndex === -1) {
        return;
      }

      const current = nodes[nodeIndex];
      const nextNode = {
        ...current,
        key: el("task-workflow-node-key")?.value?.trim() || current.key,
        type: el("task-workflow-node-type")?.value || current.type,
        label: el("task-workflow-node-label")?.value?.trim() || "",
        stage: el("task-workflow-node-stage")?.value || undefined,
      };
      const nextConfig = { ...(current.config && typeof current.config === "object" && !Array.isArray(current.config) ? current.config : {}) };

      const assignIfPresent = (fieldId, configKey, parser = (value) => value) => {
        const field = el(fieldId);
        if (!field) {
          return;
        }
        const raw = field.value.trim();
        if (!raw) {
          delete nextConfig[configKey];
          return;
        }
        nextConfig[configKey] = parser(raw);
      };

      assignIfPresent("task-workflow-node-config-store-as", "storeAs");
      assignIfPresent("task-workflow-node-config-prompt", "prompt");
      assignIfPresent("task-workflow-node-config-path", "path");
      assignIfPresent("task-workflow-node-config-operator", "operator");
      assignIfPresent("task-workflow-node-config-value", "value", (value) => safeParseJson(value, value));
      assignIfPresent("task-workflow-node-config-task-stage", "taskStage");
      assignIfPresent("task-workflow-node-config-task-status", "taskStatus");
      assignIfPresent("task-workflow-node-config-current-step", "currentStep");
      assignIfPresent("task-workflow-node-config-server-name", "serverName");
      assignIfPresent("task-workflow-node-config-tool-name", "toolName");
      assignIfPresent("task-workflow-node-config-arguments", "arguments", (value) => safeParseJson(value, {}));
      assignIfPresent("task-workflow-node-config-model", "model");
      assignIfPresent("task-workflow-node-config-max-output-tokens", "maxOutputTokens", (value) => Number(value));
      assignIfPresent("task-workflow-node-config-max-subagents-per-run", "maxSubagentsPerRun", (value) => Number(value));
      assignIfPresent("task-workflow-node-config-task", "task", (value) => safeParseJson(value, {}));
      assignIfPresent("task-workflow-node-config-context", "context", (value) => safeParseJson(value, {}));
      assignIfPresent("task-workflow-node-config-expected-action", "expectedAction");
      assignIfPresent("task-workflow-node-config-waiting-reason", "waitingReason");
      assignIfPresent("task-workflow-node-config-max-iterations", "maxIterations", (value) => Number(value));
      assignIfPresent("task-workflow-node-config-system-prompt", "systemPrompt");
      assignIfPresent("task-workflow-node-config-tools", "tools", (value) =>
        value.split(",").map((s) => s.trim()).filter(Boolean)
      );

      nextNode.config = nextConfig;
      if (!nextNode.stage) {
        delete nextNode.stage;
      }

      nodes[nodeIndex] = nextNode;
      textNode.value = JSON.stringify(nodes, null, 2);
      const picker = el("task-workflow-selected-node-picker");
      if (picker) {
        picker.value = nextNode.key;
      }
      textNode.dispatchEvent(new Event("input", { bubbles: true }));
    };

    const attachNodeInspectorEvents = () => {
      el("task-workflow-selected-node")?.addEventListener("change", () => {
        const picker = el("task-workflow-selected-node-picker");
        if (picker) {
          picker.value = el("task-workflow-selected-node").value;
        }
        syncNodeInspector();
      });

      [
        "task-workflow-node-type",
        "task-workflow-node-key",
        "task-workflow-node-label",
        "task-workflow-node-stage",
        "task-workflow-node-config-store-as",
        "task-workflow-node-config-prompt",
        "task-workflow-node-config-path",
        "task-workflow-node-config-operator",
        "task-workflow-node-config-value",
        "task-workflow-node-config-task-stage",
        "task-workflow-node-config-task-status",
        "task-workflow-node-config-current-step",
        "task-workflow-node-config-server-name",
        "task-workflow-node-config-tool-name",
        "task-workflow-node-config-arguments",
        "task-workflow-node-config-model",
        "task-workflow-node-config-max-output-tokens",
        "task-workflow-node-config-max-subagents-per-run",
        "task-workflow-node-config-task",
        "task-workflow-node-config-context",
        "task-workflow-node-config-expected-action",
        "task-workflow-node-config-waiting-reason",
      ].forEach((id) => {
        el(id)?.addEventListener("input", applyNodeChangesToTextarea);
        el(id)?.addEventListener("change", applyNodeChangesToTextarea);
      });
    };

    el("task-workflow-selected-node-picker")?.addEventListener("change", syncNodeInspector);
    el("task-workflow-nodes")?.addEventListener("input", syncNodeInspector);
    el("task-workflow-add-node")?.addEventListener("click", () => {
      const textNode = el("task-workflow-nodes");
      const picker = el("task-workflow-selected-node-picker");
      if (!textNode || !picker) {
        return;
      }
      const nodes = safeParseJson(textNode.value || "[]", []);
      const nextIndex = nodes.length + 1;
      const nextNode = {
        key: `node-${nextIndex}`,
        type: "llm_prompt",
        label: `Node ${nextIndex}`,
        stage: "execution",
        config: {},
      };
      nodes.push(nextNode);
      textNode.value = JSON.stringify(nodes, null, 2);
      picker.innerHTML = nodes.map((item) => `<option value="${escapeHtml(item.key)}"${item.key === nextNode.key ? " selected" : ""}>${escapeHtml(item.key)} · ${escapeHtml(item.type || "type")}</option>`).join("");
      picker.value = nextNode.key;
      textNode.dispatchEvent(new Event("input", { bubbles: true }));
      syncNodeInspector();
    });
    el("task-workflow-remove-node")?.addEventListener("click", () => {
      const textNode = el("task-workflow-nodes");
      const picker = el("task-workflow-selected-node-picker");
      if (!textNode || !picker) {
        return;
      }
      const nodes = safeParseJson(textNode.value || "[]", []);
      const selectedKey = picker.value;
      const nextNodes = nodes.filter((item) => item.key !== selectedKey);
      textNode.value = JSON.stringify(nextNodes, null, 2);
      picker.innerHTML = nextNodes.map((item) => `<option value="${escapeHtml(item.key)}">${escapeHtml(item.key)} · ${escapeHtml(item.type || "type")}</option>`).join("");
      if (nextNodes[0]) {
        picker.value = nextNodes[0].key;
      }
      textNode.dispatchEvent(new Event("input", { bubbles: true }));
      syncNodeInspector();
    });

    syncNodeInspector();
  }

  function renderWorkflowEdgeInspector(edge, nodes) {
    if (!edge) {
      return `
        <div class="mini-card">
          <div class="item-title">Edge Inspector</div>
          <div class="hint" style="margin-top: 4px;">Select an edge to edit routing and branch condition.</div>
        </div>
      `;
    }

    const condition = edge?.condition && typeof edge.condition === "object" && !Array.isArray(edge.condition)
      ? edge.condition
      : {};

    return `
      <div class="mini-card">
        <div class="item-title">Edge Inspector</div>
        <div class="hint" style="margin-top: 4px;">Typed editor for transitions and simple route conditions.</div>
      </div>
      <div class="panel-grid" style="margin-top: 12px;">
        <div class="form-grid">
          <div class="section-title">Selected Edge</div>
          <select id="task-workflow-selected-edge" class="select">
            <option value="${escapeHtml(edge.key || "")}" selected>${escapeHtml(edge.key || `${edge.from}-${edge.to}`)}</option>
          </select>
        </div>
        <div class="form-grid">
          <div class="section-title">Edge Key</div>
          <input id="task-workflow-edge-key" class="field" value="${escapeHtml(String(edge.key || ""))}" />
        </div>
        <div class="form-grid">
          <div class="section-title">From</div>
          <select id="task-workflow-edge-from" class="select">
            ${nodes.map((node) => `<option value="${escapeHtml(node.key)}"${node.key === edge.from ? " selected" : ""}>${escapeHtml(node.key)}</option>`).join("")}
          </select>
        </div>
        <div class="form-grid">
          <div class="section-title">To</div>
          <select id="task-workflow-edge-to" class="select">
            ${nodes.map((node) => `<option value="${escapeHtml(node.key)}"${node.key === edge.to ? " selected" : ""}>${escapeHtml(node.key)}</option>`).join("")}
          </select>
        </div>
        <div class="form-grid">
          <div class="section-title">Condition Type</div>
          <input id="task-workflow-edge-condition-type" class="field" value="${escapeHtml(String(condition.type || ""))}" placeholder="equals" />
        </div>
        <div class="form-grid">
          <div class="section-title">Condition Path</div>
          <input id="task-workflow-edge-condition-path" class="field" value="${escapeHtml(String(condition.path || ""))}" placeholder="validationResult.decision" />
        </div>
        <div class="form-grid" style="grid-column: 1 / -1;">
          <div class="section-title">Condition Value (JSON)</div>
          <textarea id="task-workflow-edge-condition-value" class="textarea json-textarea" placeholder='"approved"'>${escapeHtml(jsonText(condition.value, ""))}</textarea>
        </div>
      </div>
    `;
  }

  function bindWorkflowEdgeInspector() {
    const syncEdgeInspector = () => {
      const nodes = safeParseJson(el("task-workflow-nodes")?.value || "[]", []);
      const edges = safeParseJson(el("task-workflow-edges")?.value || "[]", []);
      const selectedKey = el("task-workflow-selected-edge-picker")?.value || "";
      const selectedEdge = edges.find((item) => (item.key || `${item.from}-${item.to}`) === selectedKey) || edges[0] || null;
      const container = el("task-workflow-edge-inspector");
      if (!container) {
        return;
      }
      container.innerHTML = renderWorkflowEdgeInspector(selectedEdge, nodes);
      attachEdgeInspectorEvents();
    };

    const applyEdgeChangesToTextarea = () => {
      const textNode = el("task-workflow-edges");
      if (!textNode) {
        return;
      }

      const edges = safeParseJson(textNode.value || "[]", []);
      const previousSelectedKey = el("task-workflow-selected-edge-picker")?.value || "";
      const edgeIndex = edges.findIndex((item) => (item.key || `${item.from}-${item.to}`) === previousSelectedKey);
      if (edgeIndex === -1) {
        return;
      }

      const current = edges[edgeIndex];
      const conditionType = el("task-workflow-edge-condition-type")?.value?.trim() || "";
      const conditionPath = el("task-workflow-edge-condition-path")?.value?.trim() || "";
      const conditionValueRaw = el("task-workflow-edge-condition-value")?.value?.trim() || "";
      const nextEdge = {
        ...current,
        key: el("task-workflow-edge-key")?.value?.trim() || current.key || "",
        from: el("task-workflow-edge-from")?.value || current.from,
        to: el("task-workflow-edge-to")?.value || current.to,
      };

      if (conditionType || conditionPath || conditionValueRaw) {
        nextEdge.condition = {
          ...(conditionType ? { type: conditionType } : {}),
          ...(conditionPath ? { path: conditionPath } : {}),
          ...(conditionValueRaw ? { value: safeParseJson(conditionValueRaw, conditionValueRaw) } : {}),
        };
      } else {
        delete nextEdge.condition;
      }

      edges[edgeIndex] = nextEdge;
      textNode.value = JSON.stringify(edges, null, 2);
      const picker = el("task-workflow-selected-edge-picker");
      if (picker) {
        picker.value = nextEdge.key || `${nextEdge.from}-${nextEdge.to}`;
      }
      textNode.dispatchEvent(new Event("input", { bubbles: true }));
    };

    const attachEdgeInspectorEvents = () => {
      [
        "task-workflow-edge-key",
        "task-workflow-edge-from",
        "task-workflow-edge-to",
        "task-workflow-edge-condition-type",
        "task-workflow-edge-condition-path",
        "task-workflow-edge-condition-value",
      ].forEach((id) => {
        el(id)?.addEventListener("input", applyEdgeChangesToTextarea);
        el(id)?.addEventListener("change", applyEdgeChangesToTextarea);
      });
    };

    el("task-workflow-selected-edge-picker")?.addEventListener("change", syncEdgeInspector);
    el("task-workflow-edges")?.addEventListener("input", syncEdgeInspector);
    el("task-workflow-nodes")?.addEventListener("input", syncEdgeInspector);
    el("task-workflow-add-edge")?.addEventListener("click", () => {
      const edgeTextNode = el("task-workflow-edges");
      const nodeTextNode = el("task-workflow-nodes");
      const picker = el("task-workflow-selected-edge-picker");
      if (!edgeTextNode || !nodeTextNode || !picker) {
        return;
      }
      const nodes = safeParseJson(nodeTextNode.value || "[]", []);
      if (nodes.length < 2) {
        return;
      }
      const edges = safeParseJson(edgeTextNode.value || "[]", []);
      const nextIndex = edges.length + 1;
      const nextEdge = {
        key: `edge-${nextIndex}`,
        from: nodes[0].key,
        to: nodes[1].key,
      };
      edges.push(nextEdge);
      edgeTextNode.value = JSON.stringify(edges, null, 2);
      picker.innerHTML = edges.map((item) => {
        const key = item.key || `${item.from}-${item.to}`;
        return `<option value="${escapeHtml(key)}"${key === nextEdge.key ? " selected" : ""}>${escapeHtml(key)}</option>`;
      }).join("");
      picker.value = nextEdge.key;
      edgeTextNode.dispatchEvent(new Event("input", { bubbles: true }));
      syncEdgeInspector();
    });
    el("task-workflow-remove-edge")?.addEventListener("click", () => {
      const textNode = el("task-workflow-edges");
      const picker = el("task-workflow-selected-edge-picker");
      if (!textNode || !picker) {
        return;
      }
      const edges = safeParseJson(textNode.value || "[]", []);
      const selectedKey = picker.value;
      const nextEdges = edges.filter((item) => (item.key || `${item.from}-${item.to}`) !== selectedKey);
      textNode.value = JSON.stringify(nextEdges, null, 2);
      picker.innerHTML = nextEdges.map((item) => {
        const key = item.key || `${item.from}-${item.to}`;
        return `<option value="${escapeHtml(key)}">${escapeHtml(key)}</option>`;
      }).join("");
      if (nextEdges[0]) {
        picker.value = nextEdges[0].key || `${nextEdges[0].from}-${nextEdges[0].to}`;
      }
      textNode.dispatchEvent(new Event("input", { bubbles: true }));
      syncEdgeInspector();
    });

    syncEdgeInspector();
  }

  function renderWorkflowExecutionSummary(execution) {
    const nodeExecutions = Array.isArray(execution?.nodeExecutions) ? execution.nodeExecutions : [];
    const recentNodes = nodeExecutions.slice(-4).reverse();

    return `
      <div class="mini-card">
        <div class="row space-between gap-sm">
          <div>
            <div class="item-title">Execution ${escapeHtml(execution.id?.slice(0, 8) || "n/a")}</div>
            <div class="item-meta">status: ${escapeHtml(execution.status || "unknown")} | active node: ${escapeHtml(execution.currentNodeKey || "n/a")}</div>
          </div>
          <div class="mcp-server-meta">
            <span class="mcp-badge ${workflowExecutionBadgeClass(execution)}">${escapeHtml(execution.status || "unknown")}</span>
          </div>
        </div>
        <div class="kv-grid" style="margin-top: 10px;">
          <div class="kv-row"><div class="kv-label">Run</div><div class="kv-value">${escapeHtml(execution.runId || "n/a")}</div></div>
          <div class="kv-row"><div class="kv-label">Task</div><div class="kv-value">${escapeHtml(execution.taskId || "n/a")}</div></div>
          <div class="kv-row"><div class="kv-label">Waiting</div><div class="kv-value">${escapeHtml(execution.waitingReason || "no")}</div></div>
          <div class="kv-row"><div class="kv-label">Nodes</div><div class="kv-value">${nodeExecutions.length}</div></div>
        </div>
        ${recentNodes.length ? `
          <div class="hint" style="margin-top: 10px;">Recent node executions</div>
          <div class="stack" style="margin-top: 8px;">
            ${recentNodes.map((node) => `
              <div class="panel-card">
                <div class="row space-between gap-sm">
                  <div class="item-meta">${escapeHtml(node.nodeKey || "node")} · ${escapeHtml(node.nodeType || "type")}</div>
                  <div class="hint">${escapeHtml(node.status || "unknown")}</div>
                </div>
                <div class="hint" style="margin-top: 4px;">edge: ${escapeHtml(node.selectedEdgeKey || "n/a")}</div>
                ${node.errorText ? `<div class="hint" style="margin-top: 4px; color: var(--danger);">${escapeHtml(node.errorText)}</div>` : ""}
              </div>
            `).join("")}
          </div>
        ` : '<div class="hint" style="margin-top: 10px;">No node executions yet.</div>'}
      </div>
    `;
  }

  function getLatestWorkflowExecution(workflowId) {
    const executions = workflowId ? (state.taskWorkflowExecutions[workflowId] || []) : [];
    return executions[0] || null;
  }

  function taskRequiresWorkflowInput(task) {
    return !!task && [
      "user_input_required",
      "user_provide_missing_input",
      "resolve_blocker",
    ].includes(String(task.expectedAction || "").trim());
  }

  function bindTaskWorkflowEditorPreview(definition) {
    const updatePreview = () => {
      try {
        const nodes = JSON.parse(el("task-workflow-nodes").value || "[]");
        const edges = JSON.parse(el("task-workflow-edges").value || "[]");
        const meta = JSON.parse(el("task-workflow-graph-meta").value || "{}");
        const stateMap = JSON.parse(el("task-workflow-state-map").value || "{}");
        const errors = validateTaskWorkflowDefinition({
          ...meta,
          nodes,
          edges,
        }, stateMap);
        el("task-workflow-graph-preview").value = JSON.stringify({
          ...meta,
          nodes,
          edges,
        }, null, 2);
        el("task-workflow-state-map-preview").value = JSON.stringify(stateMap, null, 2);
        const validationNode = el("task-workflow-validation");
        if (validationNode) {
          validationNode.innerHTML = errors.length
            ? `<div class="hint" style="color: var(--danger);">${errors.map((item) => escapeHtml(item)).join("<br />")}</div>`
            : '<div class="hint" style="color: var(--success);">Workflow graph validation passed.</div>';
        }
        const picker = el("task-workflow-selected-node-picker");
        if (picker) {
          const currentValue = picker.value;
          picker.innerHTML = nodes.map((item) => `<option value="${escapeHtml(item.key)}">${escapeHtml(item.key)} · ${escapeHtml(item.type || "type")}</option>`).join("");
          picker.value = nodes.some((item) => item.key === currentValue)
            ? currentValue
            : (nodes[0]?.key || "");
        }
        const stateBindings = workflowStateMapStages();
        stateBindings.forEach((stage) => {
          const select = el(`task-workflow-state-map-${stage}`);
          if (!select) {
            return;
          }
          const previousValue = select.value;
          select.innerHTML = '<option value="">none</option>' + nodes.map((item) => `<option value="${escapeHtml(item.key)}">${escapeHtml(item.key)}</option>`).join("");
          select.value = nodes.some((item) => item.key === previousValue)
            ? previousValue
            : (stateMap?.[stage] || "");
        });
        const edgePicker = el("task-workflow-selected-edge-picker");
        if (edgePicker) {
          const currentEdgeValue = edgePicker.value;
          edgePicker.innerHTML = edges.map((item) => {
            const key = item.key || `${item.from}-${item.to}`;
            return `<option value="${escapeHtml(key)}">${escapeHtml(key)}</option>`;
          }).join("");
          edgePicker.value = edges.some((item) => (item.key || `${item.from}-${item.to}`) === currentEdgeValue)
            ? currentEdgeValue
            : ((edges[0]?.key || (edges[0] ? `${edges[0].from}-${edges[0].to}` : "")));
        }
      } catch (error) {
        el("task-workflow-graph-preview").value = `Invalid JSON: ${error.message || "parse error"}`;
        const validationNode = el("task-workflow-validation");
        if (validationNode) {
          validationNode.innerHTML = `<div class="hint" style="color: var(--danger);">Invalid JSON: ${escapeHtml(error.message || "parse error")}</div>`;
        }
      }
    };

    ["task-workflow-nodes", "task-workflow-edges", "task-workflow-graph-meta", "task-workflow-state-map"].forEach((id) => {
      el(id)?.addEventListener("input", updatePreview);
    });

    if (definition) {
      el("task-workflow-publish")?.addEventListener("click", () => ctx.withUiError(() => ctx.actions.publishTaskWorkflowDefinition(definition.id)));
      el("task-workflow-assign")?.addEventListener("click", () => ctx.withUiError(() => ctx.actions.assignTaskWorkflowDefinition(definition.id)));
    }

    updatePreview();
  }

  return {
    bindTaskWorkflowEditorPreview,
    bindWorkflowEdgeInspector,
    bindWorkflowNodeInspector,
    bindWorkflowStateMapEditor,
    mountTaskWorkflowVisualBuilder,
    getLatestWorkflowExecution,
    getWorkflowEditorModel,
    jsonText,
    renderWorkflowExecutionSummary,
    taskRequiresWorkflowInput,
    unmountTaskWorkflowVisualBuilder,
    workflowBadgeClass,
    workflowExecutionBadgeClass,
    workflowStateMapStages,
    workflowStatusLabel,
  };
}
