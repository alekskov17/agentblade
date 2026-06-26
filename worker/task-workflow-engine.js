const WORKFLOW_ENGINE_ENABLED = String(process.env.TASK_WORKFLOW_ENGINE_ENABLED || "")
  .trim()
  .toLowerCase() === "true";

function cleanSingleLine(value, maxLength = 180) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeGraph(graphJson) {
  if (!isRecord(graphJson)) {
    return null;
  }

  const nodes = Array.isArray(graphJson.nodes)
    ? graphJson.nodes.filter((item) => isRecord(item) && String(item.key || "").trim())
    : [];
  const edges = Array.isArray(graphJson.edges)
    ? graphJson.edges.filter((item) => isRecord(item) && String(item.from || "").trim() && String(item.to || "").trim())
    : [];
  const startNodeKey = String(graphJson.startNodeKey || "").trim();

  return {
    version: Number.isFinite(Number(graphJson.version)) ? Number(graphJson.version) : 1,
    startNodeKey: startNodeKey || (nodes[0] ? String(nodes[0].key).trim() : ""),
    nodes,
    edges,
  };
}

function resolveExecutionPlan(run, project) {
  const activeDefinition = project?.activeTaskWorkflowDefinition || null;
  const activeVersion = activeDefinition?.activeVersion || null;
  const graph = normalizeGraph(activeVersion?.graphJson);

  // Workflow is active whenever the project has one configured — regardless of taskId.
  // Runs without a task (scheduler, plain chat) still follow the workflow graph if one exists.
  // "simple" mode means no workflow is configured: just generate a reply with no stage machinery.
  const workflowReady = Boolean(
    WORKFLOW_ENGINE_ENABLED
    && activeDefinition?.id
    && activeVersion?.id
    && graph?.startNodeKey
  );

  return {
    engine: workflowReady ? "workflow" : "simple",
    workflowEnabled: WORKFLOW_ENGINE_ENABLED,
    workflowReady,
    workflowDefinitionId: activeDefinition?.id || null,
    workflowDefinitionName: activeDefinition?.name || null,
    workflowVersionId: activeVersion?.id || null,
    workflowVersionNo: activeVersion?.versionNo || null,
    workflowGraph: graph,
    startNodeKey: graph?.startNodeKey || null,
    runId: run?.id || null,
    taskId: run?.taskId || null,
  };
}

function findNodeByKey(graph, nodeKey) {
  if (!graph || !nodeKey) {
    return null;
  }

  return graph.nodes.find((item) => String(item.key || "").trim() === String(nodeKey).trim()) || null;
}

function findOutgoingEdges(graph, nodeKey) {
  if (!graph || !nodeKey) {
    return [];
  }

  return graph.edges.filter((item) => String(item.from || "").trim() === String(nodeKey).trim());
}

function findMatchingEdge(graph, nodeKey, state, evaluateCondition) {
  const edges = findOutgoingEdges(graph, nodeKey);
  for (const edge of edges) {
    if (!evaluateCondition || evaluateCondition(edge.condition || edge.conditionJson || null, state)) {
      return edge;
    }
  }
  return null;
}

function findFirstNextNode(graph, nodeKey) {
  const edge = findOutgoingEdges(graph, nodeKey)[0] || null;
  if (!edge) {
    return null;
  }

  return findNodeByKey(graph, edge.to) || null;
}

function findNodeByStage(graph, stage) {
  if (!graph || !stage) {
    return null;
  }

  return graph.nodes.find((item) => String(item.stage || "").trim() === String(stage).trim()) || null;
}

function summarizeExecutionPlan(executionPlan) {
  return {
    engine: executionPlan?.engine || "simple",
    workflowEnabled: Boolean(executionPlan?.workflowEnabled),
    workflowReady: Boolean(executionPlan?.workflowReady),
    workflowDefinitionId: executionPlan?.workflowDefinitionId || null,
    workflowDefinitionName: executionPlan?.workflowDefinitionName || null,
    workflowVersionId: executionPlan?.workflowVersionId || null,
    workflowVersionNo: executionPlan?.workflowVersionNo || null,
    startNodeKey: executionPlan?.startNodeKey || null,
  };
}

function buildWorkflowContextBlocks(executionPlan) {
  if (!executionPlan || (executionPlan.engine !== "workflow" && executionPlan.engine !== "simple")) {
    return [];
  }
  if (executionPlan.engine === "simple") {
    return [];
  }

  const graph = executionPlan.workflowGraph;
  const startNode = findNodeByKey(graph, executionPlan.startNodeKey);
  const startNodeType = cleanSingleLine(startNode?.type || "unknown", 60);
  const startNodeLabel = cleanSingleLine(startNode?.label || executionPlan.startNodeKey || "start", 120);

  const llmNodes = (graph?.nodes || []).filter((n) => n.type === "llm_prompt" || n.type === "validation_stage");
  const hasPlanNode = (graph?.nodes || []).some((n) => String(n.stage || "").trim() === "planning");

  const nodeLines = llmNodes.map((n) => {
    const label = cleanSingleLine(n.label || n.key, 80);
    const stage = cleanSingleLine(n.stage || "", 40);
    const prompt = typeof n.config?.prompt === "string" && n.config.prompt.trim()
      ? `\n     Custom prompt: ${n.config.prompt.trim()}`
      : "";
    return `  - [${label}] type=${n.type}${stage ? ` stage=${stage}` : ""}${prompt}`;
  });

  const lines = [
    "Workflow runtime:",
    `Engine: workflow`,
    `Definition: ${cleanSingleLine(executionPlan.workflowDefinitionName || executionPlan.workflowDefinitionId || "workflow", 120)}`,
    `Version: ${executionPlan.workflowVersionNo || "unknown"}`,
    `Start node: ${cleanSingleLine(executionPlan.startNodeKey || "start", 120)} (${startNodeLabel}, type=${startNodeType})`,
    `Has planning stage: ${hasPlanNode ? "yes" : "no"}`,
  ];

  if (nodeLines.length) {
    lines.push(`LLM nodes in this workflow:\n${nodeLines.join("\n")}`);
  }

  lines.push(
    hasPlanNode
      ? "Behavior: follow the planning → execution → validation flow defined by the workflow."
      : "Behavior: this workflow has NO planning stage. Do NOT produce a plan or ask for confirmation. Execute the task directly based on the user request and any custom prompts above."
  );

  return [lines.join("\n")];
}

module.exports = {
  buildWorkflowContextBlocks,
  findFirstNextNode,
  findMatchingEdge,
  findNodeByStage,
  findOutgoingEdges,
  findNodeByKey,
  resolveExecutionPlan,
  summarizeExecutionPlan,
};
