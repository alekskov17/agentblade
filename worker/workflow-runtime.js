const {
  findFirstNextNode,
  findMatchingEdge,
  findNodeByKey,
  findNodeByStage,
  findOutgoingEdges,
  summarizeExecutionPlan,
} = require("./task-workflow-engine");
const {
  evaluateCondition,
} = require("./workflow-condition");
const {
  resolveNodeConfigTemplates,
} = require("./workflow-node-config");
const {
  executePortainerDeployTemplate,
  executePortainerDeployVerify,
  executePortainerTemplatePreflight,
} = require("./portainer-workflow-nodes");

function normalizeWorkflowJsonObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function findWorkflowEdgeKey(graph, fromNodeKey, toNodeKey) {
  const edge = findOutgoingEdges(graph, fromNodeKey)
    .find((item) => String(item.to || "").trim() === String(toNodeKey || "").trim());
  return edge?.key ? String(edge.key).trim() : "";
}

function createWorkflowRuntime({ executionPlan, run, project = null, apiPost, apiPatch, handlers = {}, taskAdapter = null, mcpInvoker = null, subagentInvoker = null, agentLoopInvoker = null, routerInvoker = null }) {
  const state = {
    execution: null,
    currentNodeKey: executionPlan?.startNodeKey || null,
    lastCompletedNodeKey: null,
    subagentCount: 0,
    resultJson: {},
    stateJson: {
      runId: run?.id || null,
      taskId: run?.taskId || null,
      branchId: run?.branchId || null,
      executionPlan: summarizeExecutionPlan(executionPlan),
    },
    taskId: run?.taskId || null,
  };

  async function begin(initialInput = {}) {
    if (!isEnabled()) {
      return null;
    }

    state.execution = await apiPost(`/task-workflows/${executionPlan.workflowDefinitionId}/executions`, {
      workflowVersionId: executionPlan.workflowVersionId,
      taskId: run.taskId || undefined,
      runId: run.id,
      status: "running",
      currentNodeKey: executionPlan.startNodeKey || undefined,
      stateJson: {
        ...state.stateJson,
        ...normalizeWorkflowJsonObject(initialInput),
      },
      resultJson: {},
    });

    return state.execution;
  }

  function isEnabled() {
    return Boolean(
      executionPlan
      && executionPlan.engine === "workflow"
      && executionPlan.workflowDefinitionId
      && executionPlan.workflowVersionId
    );
  }

  function getNodeByKey(nodeKey) {
    return findNodeByKey(executionPlan?.workflowGraph, nodeKey);
  }

  function getNextNode(nodeKey) {
    return findFirstNextNode(executionPlan?.workflowGraph, nodeKey);
  }

  function resolveNextNodeKey(nodeKey, stateOverride = null) {
    const effectiveState = stateOverride && typeof stateOverride === "object"
      ? stateOverride
      : state.stateJson;
    const edge = findMatchingEdge(
      executionPlan?.workflowGraph,
      nodeKey,
      effectiveState,
      evaluateCondition,
    );

    return edge?.to ? String(edge.to).trim() : null;
  }

  function getNodeForStage(stage, fallbackNodeKey = executionPlan?.startNodeKey) {
    return findNodeByStage(executionPlan?.workflowGraph, stage)
      || (fallbackNodeKey ? getNextNode(fallbackNodeKey) : null)
      || null;
  }

  async function patchExecution(body) {
    if (!state.execution?.id) {
      return null;
    }

    const updated = await apiPatch(`/task-workflows/executions/${state.execution.id}`, body);
    state.execution = updated;
    if (body.currentNodeKey !== undefined) {
      state.currentNodeKey = body.currentNodeKey || null;
    }
    if (body.stateJson && typeof body.stateJson === "object") {
      state.stateJson = normalizeWorkflowJsonObject(body.stateJson);
    }
    if (body.resultJson && typeof body.resultJson === "object") {
      state.resultJson = normalizeWorkflowJsonObject(body.resultJson);
    }
    return updated;
  }

  async function executeMcpToolNode(node, params = {}) {
    if (typeof mcpInvoker !== "function" || !project) {
      throw new Error("MCP tool execution is not configured for this workflow runtime");
    }

    const config = params.config && typeof params.config === "object" && !Array.isArray(params.config)
      ? params.config
      : {};
    const templateState = {
      run: {
        id: run?.id || null,
        taskId: run?.taskId || null,
        branchId: run?.branchId || null,
      },
      workflow: {
        state: state.stateJson,
        result: state.resultJson,
      },
      input: params.inputJson || {},
      state: params.stateJson || {},
    };
    const resolvedServerName = resolveNodeConfigTemplates(config.serverName || "", templateState);
    const resolvedToolName = resolveNodeConfigTemplates(config.toolName || "", templateState);
    const resolvedArguments = resolveNodeConfigTemplates(config.arguments || {}, templateState);

    if (!resolvedServerName || !resolvedToolName) {
      throw new Error("mcp_tool node requires config.serverName and config.toolName");
    }

    return await mcpInvoker(project, String(resolvedServerName), String(resolvedToolName), resolvedArguments);
  }

  async function executeSubagentNode(node, params = {}) {
    if (typeof subagentInvoker !== "function" || !project) {
      throw new Error("Subagent execution is not configured for this workflow runtime");
    }

    const config = params.config && typeof params.config === "object" && !Array.isArray(params.config)
      ? params.config
      : {};
    const templateState = {
      run: {
        id: run?.id || null,
        taskId: run?.taskId || null,
        branchId: run?.branchId || null,
      },
      workflow: {
        state: state.stateJson,
        result: state.resultJson,
      },
      input: params.inputJson || {},
      state: params.stateJson || {},
    };

    const maxSubagentsPerRun = Math.max(1, Number(config.maxSubagentsPerRun || 3) || 3);
    if (state.subagentCount >= maxSubagentsPerRun) {
      throw new Error(`Subagent limit exceeded for this run (${maxSubagentsPerRun})`);
    }

    const resolvedPrompt = String(resolveNodeConfigTemplates(config.prompt || "", templateState) || "").trim();
    if (!resolvedPrompt) {
      throw new Error("subagent node requires config.prompt");
    }

    const resolvedModel = String(resolveNodeConfigTemplates(config.model || "", templateState) || "").trim();
    const resolvedMaxOutputTokens = Number(resolveNodeConfigTemplates(config.maxOutputTokens || 800, templateState) || 800);
    const resolvedContext = resolveNodeConfigTemplates(config.context || {}, templateState);
    const resolvedTask = resolveNodeConfigTemplates(config.task || {}, templateState);
    const boundedMaxOutputTokens = Math.max(128, Math.min(2000, Number.isFinite(resolvedMaxOutputTokens) ? resolvedMaxOutputTokens : 800));

    state.subagentCount += 1;

    return await subagentInvoker(project, {
      run,
      node,
      prompt: resolvedPrompt,
      context: resolvedContext,
      task: resolvedTask,
      model: resolvedModel || null,
      maxOutputTokens: boundedMaxOutputTokens,
      subagentIndex: state.subagentCount,
      maxSubagentsPerRun,
    });
  }

  async function executeRouterNode(node, params = {}) {
    if (typeof routerInvoker !== "function" || !project) {
      throw new Error("Router execution is not configured for this workflow runtime");
    }

    const config = params.config && typeof params.config === "object" && !Array.isArray(params.config)
      ? params.config
      : {};
    const templateState = {
      run: { id: run?.id || null, taskId: run?.taskId || null, branchId: run?.branchId || null },
      workflow: { state: state.stateJson, result: state.resultJson },
      input: params.inputJson || {},
      state: params.stateJson || {},
    };

    const resolvedPrompt = String(resolveNodeConfigTemplates(config.prompt || "", templateState) || "").trim();
    const routes = Array.isArray(config.routes) ? config.routes : [];

    if (!routes.length) {
      throw new Error("llm_router node requires config.routes with at least one entry");
    }

    // Resolve the next node by finding the edge whose key matches the chosen edgeKey
    const { chosenEdgeKey, reasoning } = await routerInvoker(project, {
      run,
      node,
      prompt: resolvedPrompt,
      routes,
      inputJson: params.inputJson || {},
      stateJson: params.stateJson || {},
      messages: params.messages || [],
    });

    const graph = executionPlan.workflowGraph;
    const outgoingEdges = graph
      ? (graph.edges || []).filter((e) => String(e.from || "").trim() === String(node.key || "").trim())
      : [];
    const matchedEdge = outgoingEdges.find((e) => String(e.key || "").trim() === chosenEdgeKey);
    const resolvedNextKey = matchedEdge
      ? String(matchedEdge.to || "").trim()
      : (outgoingEdges[0] ? String(outgoingEdges[0].to || "").trim() : null);

    const storeAs = String(config.storeAs || "routerDecision").trim() || "routerDecision";

    return {
      chosenEdgeKey,
      reasoning,
      resolvedNextKey,
      storeAs,
    };
  }

  async function executeAgentLoopNode(node, params = {}) {
    if (typeof agentLoopInvoker !== "function" || !project) {
      throw new Error("Agent loop execution is not configured for this workflow runtime");
    }

    const config = params.config && typeof params.config === "object" && !Array.isArray(params.config)
      ? params.config
      : {};
    const templateState = {
      run: {
        id: run?.id || null,
        taskId: run?.taskId || null,
        branchId: run?.branchId || null,
      },
      workflow: {
        state: state.stateJson,
        result: state.resultJson,
      },
      input: params.inputJson || {},
      state: params.stateJson || {},
    };

    const resolvedSystemPrompt = String(resolveNodeConfigTemplates(config.systemPrompt || "", templateState) || "").trim();
    const resolvedMaxIterations = Math.max(1, Math.min(10, Number(config.maxIterations || 5) || 5));
    const resolvedMaxOutputTokens = Math.max(256, Math.min(8192, Number(config.maxOutputTokens || 4096) || 4096));
    const resolvedAllowedTools = Array.isArray(config.tools) && config.tools.length && config.tools[0] !== "all"
      ? config.tools.map(String)
      : null;
    const resolvedModel = String(resolveNodeConfigTemplates(config.model || "", templateState) || "").trim();

    return await agentLoopInvoker(project, {
      run,
      node,
      systemPrompt: resolvedSystemPrompt,
      allowedTools: resolvedAllowedTools,
      maxIterations: resolvedMaxIterations,
      maxOutputTokens: resolvedMaxOutputTokens,
      model: resolvedModel || null,
      inputJson: params.inputJson || {},
      stateJson: params.stateJson || {},
      messages: params.messages || [],
    });
  }

  async function executePortainerTemplatePreflightNode(node, params = {}) {
    return await executePortainerTemplatePreflight(api, node, params);
  }

  async function executePortainerDeployTemplateNode(node, params = {}) {
    return await executePortainerDeployTemplate(api, node, params);
  }

  async function executePortainerDeployVerifyNode(node, params = {}) {
    return await executePortainerDeployVerify(api, node, params);
  }

  async function enterNode(node, inputJson = {}, options = {}) {
    if (!state.execution?.id || !node?.key || !node?.type) {
      return null;
    }

    const fromNodeKey = options.fromNodeKey || state.currentNodeKey || "";
    const selectedEdgeKey = options.selectedEdgeKey !== undefined
      ? options.selectedEdgeKey
      : (fromNodeKey && fromNodeKey !== node.key
        ? findWorkflowEdgeKey(executionPlan.workflowGraph, fromNodeKey, node.key)
        : "");

    return await apiPost(`/task-workflows/executions/${state.execution.id}/nodes`, {
      nodeKey: String(node.key).trim(),
      nodeType: String(node.type).trim(),
      status: "running",
      inputJson: normalizeWorkflowJsonObject(inputJson),
      ...(selectedEdgeKey ? { selectedEdgeKey } : {}),
    });
  }

  async function completeNode(nodeExecution, node, outputJson = {}, options = {}) {
    if (!nodeExecution?.id) {
      return null;
    }

    const nextNodeKey = options.nextNodeKey || null;
    const selectedEdgeKey = options.selectedEdgeKey !== undefined
      ? options.selectedEdgeKey
      : (nextNodeKey ? findWorkflowEdgeKey(executionPlan.workflowGraph, node?.key, nextNodeKey) : "");

    await apiPatch(`/task-workflows/node-executions/${nodeExecution.id}`, {
      status: options.status || "completed",
      outputJson: normalizeWorkflowJsonObject(outputJson),
      ...(selectedEdgeKey ? { selectedEdgeKey } : {}),
      ...(options.errorText ? { errorText: options.errorText } : {}),
    });

    state.lastCompletedNodeKey = node?.key || state.lastCompletedNodeKey;
    return await patchExecution({
      currentNodeKey: nextNodeKey || node?.key || state.currentNodeKey,
      stateJson: {
        ...state.stateJson,
        activeNodeKey: nextNodeKey || node?.key || null,
        lastCompletedNodeKey: node?.key || state.lastCompletedNodeKey || null,
        ...normalizeWorkflowJsonObject(options.stateJson),
      },
    });
  }

  async function finish(resultJson = {}, options = {}) {
    if (!state.execution?.id) {
      return null;
    }

    return await patchExecution({
      status: options.status || "completed",
      currentNodeKey: options.currentNodeKey || state.currentNodeKey || undefined,
      waitingReason: options.waitingReason || "",
      errorText: options.errorText || "",
      stateJson: {
        ...state.stateJson,
        ...normalizeWorkflowJsonObject(options.stateJson),
      },
      resultJson: normalizeWorkflowJsonObject(resultJson),
    });
  }

  async function waitAtNode(nodeExecution, node, outputJson = {}, options = {}) {
    if (!nodeExecution?.id) {
      return null;
    }

    await apiPatch(`/task-workflows/node-executions/${nodeExecution.id}`, {
      status: "waiting",
      outputJson: normalizeWorkflowJsonObject(outputJson),
      ...(options.errorText ? { errorText: options.errorText } : {}),
    });

    return await patchExecution({
      status: "waiting",
      currentNodeKey: node?.key || state.currentNodeKey || undefined,
      waitingReason: options.waitingReason || "",
      stateJson: {
        ...state.stateJson,
        activeNodeKey: node?.key || null,
        waitingReason: options.waitingReason || "",
        ...normalizeWorkflowJsonObject(options.stateJson),
      },
      resultJson: normalizeWorkflowJsonObject(options.resultJson || {}),
    });
  }

  function getHandlerForNode(node) {
    const key = resolveHandlerKey(node);
    return handlers[key] || null;
  }

  function resolveHandlerKey(node) {
    if (!node) {
      return "";
    }

    const nodeType = String(node.type || "").trim();
    const nodeStage = String(node.stage || "").trim().toLowerCase();
    if (nodeStage === "validation") {
      return "validation_stage";
    }

    return nodeType;
  }

  async function dispatchNode(node, payload = {}) {
    const handler = getHandlerForNode(node);
    if (!handler || typeof handler.execute !== "function") {
      return null;
    }

    return await handler.execute({
      runtime: api,
      executionPlan,
      node,
      ...payload,
    });
  }

  async function runPlannedPath(steps = []) {
    const results = [];

    for (const step of steps) {
      if (!step?.node) {
        continue;
      }

      const result = await dispatchNode(step.node, step.payload || {});
      results.push({
        nodeKey: step.node.key,
        result,
      });
    }

    return results;
  }

  const api = {
    apiPost,
    begin,
    completeNode,
    dispatchNode,
    enterNode,
    executeAgentLoopNode,
    executePortainerDeployTemplateNode,
    executePortainerDeployVerifyNode,
    executePortainerTemplatePreflightNode,
    executeRouterNode,
    executeMcpToolNode,
    executeSubagentNode,
    executionPlan,
    finish,
    getHandlerForNode,
    getNextNode,
    getNodeByKey,
    getNodeForStage,
    getHandlerForNode,
    isEnabled,
    patchExecution,
    resolveNextNodeKey,
    resolveHandlerKey,
    runPlannedPath,
    run,
    state,
    taskAdapter,
    waitAtNode,
  };

  return api;
}

module.exports = {
  createWorkflowRuntime,
  findWorkflowEdgeKey,
  normalizeWorkflowJsonObject,
};
