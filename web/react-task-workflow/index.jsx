import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BaseEdge,
  ViewportPortal,
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  Controls,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  reconnectEdge,
  useNodesInitialized,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  DEFAULT_NODE_TYPE,
  EDGE_CONDITION_OPERATORS,
  STATE_MAP_STAGES,
  descriptionFromType,
  titleFromType,
} from "./constants.js";
import { WorkflowPalette } from "./components/WorkflowPalette.jsx";
import { WorkflowInspector } from "./components/WorkflowInspector.jsx";
import "./visual-builder.css";

function WorkflowCanvasNode({ data, selected }) {
  const typeLabel = titleFromType(data.type || "node");
  const typeDescription = descriptionFromType(data.type || "node");
  const accent = data.type === "finish"
    ? "done"
    : data.type === "start"
      ? "start"
      : data.type === "validation_stage"
        ? "validation"
        : data.type === "condition"
          ? "condition"
          : data.type === "llm_router"
            ? "router"
            : "default";

  const routes = Array.isArray(data.routes) && data.routes.length ? data.routes : null;

  return (
    <div className={`workflow-node-card workflow-node-card-${accent}${selected ? " workflow-node-card-selected" : ""}${data.hasErrors ? " workflow-node-card-invalid" : ""}`} title={data.errorSummary || typeDescription}>
      <Handle type="target" position={Position.Left} />
      <div className="workflow-node-head">
        <div className="workflow-node-type" title={typeDescription}>{typeLabel}</div>
        <div className="workflow-node-head-meta">
          {data.errorCount ? <div className="workflow-node-error-pill">{data.errorCount} issue{data.errorCount === 1 ? "" : "s"}</div> : null}
          {data.stage ? <div className="workflow-node-stage-pill">{data.stage}</div> : null}
        </div>
      </div>
      <div className="workflow-node-label">{data.label || "Node"}</div>
      <div className="workflow-node-subline">{String(data.type || "node").toUpperCase()}</div>

      {routes ? (
        // One handle per route, evenly spaced on the right side
        routes.map((route, i) => {
          const total = routes.length;
          const offsetPct = total === 1 ? 50 : Math.round((i / (total - 1)) * 100);
          return (
            <Handle
              key={route.edgeKey || i}
              id={route.edgeKey || `route-${i}`}
              type="source"
              position={Position.Right}
              style={{ top: `${offsetPct}%` }}
              title={route.label || route.edgeKey || ""}
            />
          );
        })
      ) : (
        <Handle type="source" position={Position.Right} />
      )}

      {routes && (
        <div className="workflow-node-router-routes">
          {routes.map((route, i) => (
            <div key={route.edgeKey || i} className="workflow-node-router-route">
              <span className="workflow-node-router-dot" />
              <span>{route.label || route.edgeKey || `route-${i}`}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function WorkflowCanvasEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  label,
  selected,
  data,
  interactionWidth,
}) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
  });
  const isConditional = !!data?.condition;
  const stroke = isConditional ? "rgba(255, 205, 110, 0.95)" : "rgba(144, 228, 255, 0.92)";

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={isConditional ? "url(#workflow-edge-arrow-conditional)" : "url(#workflow-edge-arrow)"}
        interactionWidth={interactionWidth || 28}
        style={{
          stroke,
          strokeWidth: selected ? 3 : 2.25,
        }}
      />
      {label ? (
        <EdgeLabelRenderer>
          <div
            className={`workflow-native-edge-label${selected ? " workflow-native-edge-label-selected" : ""}`}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY - 12}px)`,
            }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

function WorkflowManualEdges({ nodes, edges, selectedEdgeId, onSelectEdge }) {
  const nodeMap = new Map((Array.isArray(nodes) ? nodes : []).map((node) => [node.id, node]));
  const nodeWidth = 190;
  const nodeHeight = 92;

  return (
    <ViewportPortal>
      <svg className="workflow-manual-edges-layer" width="4000" height="4000" viewBox="0 0 4000 4000">
        {(Array.isArray(edges) ? edges : []).map((edge) => {
          const source = nodeMap.get(edge.source);
          const target = nodeMap.get(edge.target);
          if (!source || !target) {
            return null;
          }

          const sourceX = Number(source.position?.x || 0) + nodeWidth;
          const sourceY = Number(source.position?.y || 0) + nodeHeight / 2;
          const targetX = Number(target.position?.x || 0);
          const targetY = Number(target.position?.y || 0) + nodeHeight / 2;
          const distance = Math.max(56, Math.abs(targetX - sourceX) * 0.38);
          const pathData = `M ${sourceX} ${sourceY} C ${sourceX + distance} ${sourceY}, ${targetX - distance} ${targetY}, ${targetX} ${targetY}`;
          const hasErrors = !!edge.data?.hasErrors;
          const stroke = hasErrors
            ? "rgba(255, 133, 133, 0.96)"
            : edge.data?.condition
              ? "rgba(255, 205, 110, 0.95)"
              : "rgba(144, 228, 255, 0.92)";
          const label = edge.label || "";
          const isSelected = selectedEdgeId === edge.id;

          return (
            <g key={edge.id}>
              <path
                d={pathData}
                className="workflow-manual-edge-hit"
                fill="none"
                stroke="transparent"
                strokeWidth="18"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectEdge(edge.id);
                }}
              />
              <path
                d={pathData}
                className={`workflow-manual-edge-path${isSelected ? " workflow-manual-edge-path-selected" : ""}${hasErrors ? " workflow-manual-edge-path-invalid" : ""}`}
                fill="none"
                stroke={stroke}
                strokeWidth={isSelected ? "3.25" : "2.25"}
                markerEnd={edge.data?.condition ? "url(#workflow-edge-arrow-conditional)" : "url(#workflow-edge-arrow)"}
              />
              {label ? (
                <text
                  x={(sourceX + targetX) / 2}
                  y={Math.min(sourceY, targetY) - 10}
                  textAnchor="middle"
                  className={`workflow-manual-edge-label${isSelected ? " workflow-manual-edge-label-selected" : ""}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectEdge(edge.id);
                  }}
                >
                  {label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </ViewportPortal>
  );
}

function inferPosition(node, index) {
  const position = node && typeof node.position === "object" ? node.position : null;
  if (position && Number.isFinite(position.x) && Number.isFinite(position.y)) {
    return { x: position.x, y: position.y };
  }

  return {
    x: 80 + (index % 4) * 240,
    y: 80 + Math.floor(index / 4) * 160,
  };
}

function hasSavedPosition(node) {
  return !!(
    node
    && typeof node.position === "object"
    && Number.isFinite(node.position.x)
    && Number.isFinite(node.position.y)
  );
}

function buildAutoLayout(nodes, edges) {
  const list = Array.isArray(nodes) ? nodes : [];
  const transitions = Array.isArray(edges) ? edges : [];
  if (!list.length) {
    return [];
  }

  const adjacency = new Map();
  const indegree = new Map();
  list.forEach((node) => {
    adjacency.set(node.key, []);
    indegree.set(node.key, 0);
  });

  transitions.forEach((edge) => {
    if (!adjacency.has(edge.from) || !adjacency.has(edge.to)) {
      return;
    }
    adjacency.get(edge.from).push(edge.to);
    indegree.set(edge.to, (indegree.get(edge.to) || 0) + 1);
  });

  const queue = list
    .filter((node) => (indegree.get(node.key) || 0) === 0)
    .map((node) => node.key);
  const levelByKey = new Map();
  queue.forEach((key) => levelByKey.set(key, 0));

  while (queue.length) {
    const current = queue.shift();
    const currentLevel = levelByKey.get(current) || 0;
    (adjacency.get(current) || []).forEach((target) => {
      const nextLevel = Math.max(levelByKey.get(target) || 0, currentLevel + 1);
      levelByKey.set(target, nextLevel);
      indegree.set(target, (indegree.get(target) || 0) - 1);
      if ((indegree.get(target) || 0) === 0) {
        queue.push(target);
      }
    });
  }

  const columns = new Map();
  list.forEach((node, index) => {
    const level = levelByKey.get(node.key) ?? 0;
    const column = columns.get(level) || [];
    column.push({ node, index });
    columns.set(level, column);
  });

  const positioned = new Map();
  [...columns.entries()]
    .sort((a, b) => a[0] - b[0])
    .forEach(([level, items]) => {
      items.forEach(({ node }, row) => {
        positioned.set(node.key, {
          x: 80 + level * 280,
          y: 80 + row * 170,
        });
      });
    });

  return list.map((node, index) => ({
    ...node,
    position: hasSavedPosition(node)
      ? node.position
      : (positioned.get(node.key) || inferPosition(node, index)),
  }));
}

function edgeKey(edge, index = 0) {
  return String(edge?.key || `${edge?.from || "from"}-${edge?.to || "to"}` || `edge-${index + 1}`);
}

function toFlowNodes(nodes, edges) {
  return buildAutoLayout(nodes, edges).map((node, index) => ({
    id: String(node.key || `node-${index + 1}`),
    type: "workflowNode",
    position: inferPosition(node, index),
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    data: {
      label: String(node.label || node.key || "Node"),
      type: String(node.type || DEFAULT_NODE_TYPE),
      stage: String(node.stage || ""),
      hasErrors: Array.isArray(node.validationIssues) && node.validationIssues.length > 0,
      errorCount: Array.isArray(node.validationIssues) ? node.validationIssues.length : 0,
      errorSummary: Array.isArray(node.validationIssues) ? node.validationIssues.join("\n") : "",
      routes: node.type === "llm_router" && Array.isArray(node.config?.routes) ? node.config.routes : null,
    },
    style: {
      width: 190,
      ...(node.type === "llm_router" && Array.isArray(node.config?.routes) && node.config.routes.length > 2
        ? { minHeight: 60 + node.config.routes.length * 18 }
        : {}),
    },
    selected: false,
    draggable: true,
    selectable: true,
    className: `workflow-builder-node workflow-builder-node-${String(node.type || DEFAULT_NODE_TYPE).replace(/[^a-z0-9_-]/gi, "-")}`,
  }));
}

function validateNode(node, allNodes, mcp) {
  const issues = [];
  const type = String(node?.type || "").trim();
  const key = String(node?.key || "").trim();
  const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config) ? node.config : {};

  if (!key) {
    issues.push("Node key is required.");
  }
  if (!type) {
    issues.push("Node type is required.");
    return issues;
  }

  if (type === "start") {
    const startCount = allNodes.filter((item) => item?.type === "start").length;
    if (startCount !== 1) {
      issues.push("Workflow must contain exactly one start node.");
    }
  }

  if (type === "llm_prompt" || type === "validation_stage") {
    if (!String(config.prompt || "").trim()) {
      issues.push("Prompt is required.");
    }
  }

  if (type === "condition") {
    if (!String(config.path || "").trim()) {
      issues.push("Condition path is required.");
    }
    if (!String(config.operator || "").trim()) {
      issues.push("Condition operator is required.");
    }
  }

  if (type === "set_task_state") {
    if (!String(config.taskStage || "").trim() && !String(config.taskStatus || "").trim() && !String(config.currentStep || "").trim()) {
      issues.push("At least one task state field is required.");
    }
  }

  if (type === "subagent") {
    if (!String(config.prompt || "").trim()) {
      issues.push("Subagent prompt is required.");
    }
  }

  if (type === "user_input") {
    if (!String(config.prompt || "").trim()) {
      issues.push("User input prompt is required.");
    }
  }

  if (type === "mcp_tool") {
    const serverName = String(config.serverName || "").trim();
    const toolName = String(config.toolName || "").trim();
    if (!serverName) {
      issues.push("MCP server is required.");
    }
    if (!toolName) {
      issues.push("MCP tool is required.");
    }

    const serverCatalog = serverName ? mcp?.catalogs?.[serverName] : null;
    const selectedTool = Array.isArray(serverCatalog) ? serverCatalog.find((tool) => tool.name === toolName) || null : null;
    const schema = selectedTool?.inputSchema && typeof selectedTool.inputSchema === "object" ? selectedTool.inputSchema : null;
    const requiredFields = Array.isArray(schema?.required) ? schema.required : [];
    const args = config.arguments && typeof config.arguments === "object" && !Array.isArray(config.arguments) ? config.arguments : {};
    requiredFields.forEach((field) => {
      const value = args[field];
      if (value === undefined || value === null || value === "") {
        issues.push(`Required MCP argument missing: ${field}`);
      }
    });
  }

  if (type === "portainer_template_preflight") {
    const templateSearch = String(config.templateSearch || "").trim();
    const templateId = Number(config.templateId);
    if (!templateSearch && (!Number.isFinite(templateId) || templateId <= 0)) {
      issues.push("Template search or template ID is required.");
    }
    if (!String(config.stackName || "").trim()) {
      issues.push("Stack name is required.");
    }
  }

  if (type === "portainer_deploy_template") {
    if (!String(config.storeFrom || "portainerDeployState").trim()) {
      issues.push("Preflight state key is required.");
    }
  }

  return issues;
}

function validateEdge(edge, index, allNodes, allEdges) {
  const issues = [];
  const currentEdgeKey = edgeKey(edge, index);
  const from = String(edge?.from || "").trim();
  const to = String(edge?.to || "").trim();
  const nodeKeys = new Set((Array.isArray(allNodes) ? allNodes : []).map((node) => String(node?.key || "").trim()).filter(Boolean));
  const condition = edge?.condition && typeof edge.condition === "object" && !Array.isArray(edge.condition)
    ? edge.condition
    : null;
  const op = String(condition?.op || "always").trim() || "always";

  if (!currentEdgeKey) {
    issues.push("Edge key is required.");
  }
  if (!from) {
    issues.push("Source node is required.");
  }
  if (!to) {
    issues.push("Target node is required.");
  }
  if (from && !nodeKeys.has(from)) {
    issues.push("Source node does not exist.");
  }
  if (to && !nodeKeys.has(to)) {
    issues.push("Target node does not exist.");
  }
  if (from && to && from === to) {
    issues.push("Edge cannot connect node to itself.");
  }

  const duplicates = (Array.isArray(allEdges) ? allEdges : []).filter((candidate, candidateIndex) => {
    if (candidateIndex === index) {
      return false;
    }
    return String(candidate?.from || "").trim() === from && String(candidate?.to || "").trim() === to;
  });
  if (from && to && duplicates.length) {
    issues.push("Duplicate edge between the same nodes.");
  }

  const duplicateKeys = (Array.isArray(allEdges) ? allEdges : []).filter((candidate, candidateIndex) => {
    if (candidateIndex === index) {
      return false;
    }
    return edgeKey(candidate, candidateIndex) === currentEdgeKey;
  });
  if (currentEdgeKey && duplicateKeys.length) {
    issues.push("Edge key must be unique.");
  }

  const sourceNode = (Array.isArray(allNodes) ? allNodes : []).find((node) => String(node?.key || "").trim() === from) || null;
  if (sourceNode?.type === "finish") {
    issues.push("Finish node cannot have outgoing edges.");
  }

  if (!EDGE_CONDITION_OPERATORS.includes(op)) {
    issues.push(`Unsupported edge operator: ${op}`);
    return issues;
  }

  if (!["always"].includes(op) && !String(condition?.path || "").trim()) {
    issues.push("Condition path is required for this operator.");
  }

  if (["equals", "not_equals"].includes(op) && !Object.prototype.hasOwnProperty.call(condition || {}, "value")) {
    issues.push("Condition value is required for this operator.");
  }

  if (op === "in") {
    if (!Array.isArray(condition?.values) || !condition.values.length) {
      issues.push("Condition values array is required for 'in' operator.");
    }
  }

  return issues;
}

function toFlowEdges(edges, edgeValidationByKey = {}) {
  return (Array.isArray(edges) ? edges : []).map((edge, index) => {
    const condition = edge && typeof edge.condition === "object" && !Array.isArray(edge.condition)
      ? edge.condition
      : null;
    const currentEdgeKey = edgeKey(edge, index);
    const issues = edgeValidationByKey[currentEdgeKey] || [];

    const op = String(condition?.op || "").trim();
    const label = op ? `${op}${condition?.path ? `: ${condition.path}` : ""}` : "";

    return {
      id: currentEdgeKey,
      type: "workflowEdge",
      source: String(edge.from || ""),
      target: String(edge.to || ""),
      label,
      data: {
        condition,
        hasErrors: issues.length > 0,
        errorSummary: issues.join("\n"),
      },
      selected: false,
      selectable: true,
      className: condition ? "workflow-builder-edge workflow-builder-edge-conditional" : "workflow-builder-edge",
    };
  });
}

function mergeFlowNodes(flowNodes, workflowNodes) {
  const previousByKey = new Map((Array.isArray(workflowNodes) ? workflowNodes : []).map((node) => [String(node.key || ""), node]));

  return flowNodes.map((node) => {
    const previous = previousByKey.get(node.id) || {};
    return {
      ...previous,
      key: node.id,
      label: previous.label || node.data?.label || node.id,
      type: previous.type || node.data?.type || DEFAULT_NODE_TYPE,
      ...(previous.stage ? { stage: previous.stage } : {}),
      ...(previous.config ? { config: previous.config } : {}),
      position: {
        x: Number(node.position?.x || 0),
        y: Number(node.position?.y || 0),
      },
    };
  });
}

function mergeFlowEdges(flowEdges, workflowEdges) {
  const previousByKey = new Map((Array.isArray(workflowEdges) ? workflowEdges : []).map((edge, index) => [edgeKey(edge, index), edge]));

  return flowEdges.map((edge) => {
    const previous = previousByKey.get(edge.id) || {};
    return {
      ...previous,
      ...(previous.key ? { key: previous.key } : edge.id.startsWith("edge-") ? { key: edge.id } : {}),
      from: edge.source,
      to: edge.target,
    };
  });
}

function nextNodeKey(nodes) {
  const existing = new Set(nodes.map((node) => String(node.key || "")));
  let index = nodes.length + 1;
  while (existing.has(`node-${index}`)) {
    index += 1;
  }
  return `node-${index}`;
}

function nextEdgeKey(edges) {
  const existing = new Set(edges.map((edge, index) => edgeKey(edge, index)));
  let index = edges.length + 1;
  while (existing.has(`edge-${index}`)) {
    index += 1;
  }
  return `edge-${index}`;
}

function buildWorkflowEdge(edges, sourceKey, targetKey, forcedKey = null) {
  const from = String(sourceKey || "").trim();
  const to = String(targetKey || "").trim();
  if (!from || !to || from === to) {
    return null;
  }

  const exists = edges.some((edge) => String(edge?.from || "") === from && String(edge?.to || "") === to);
  if (exists) {
    return null;
  }

  return {
    key: forcedKey || nextEdgeKey(edges),
    from,
    to,
  };
}

function createWorkflowNode(type, nodes) {
  const normalizedType = String(type || DEFAULT_NODE_TYPE).trim() || DEFAULT_NODE_TYPE;
  const key = nextNodeKey(nodes);
  const defaultConfigByType = {
    portainer_template_preflight: {
      serverName: "adapter-portainer-local",
      environmentId: "1",
      templateSource: "custom",
      mode: "auto",
      requiredNetworks: ["traefik-public"],
      variablesJson: {},
      storeAs: "portainerDeployState",
    },
    portainer_deploy_template: {
      storeFrom: "portainerDeployState",
      storeAs: "portainerDeployResult",
    },
    portainer_deploy_verify: {
      preflightStore: "portainerDeployState",
      deployStore: "portainerDeployResult",
      storeAs: "portainerDeployVerification",
    },
  };

  return {
    key,
    type: normalizedType,
    label: normalizedType === "start"
      ? "Start"
      : normalizedType === "finish"
        ? "Finish"
        : titleFromType(normalizedType),
    position: {
      x: 120 + (nodes.length % 3) * 220,
      y: 120 + Math.floor(nodes.length / 3) * 180,
    },
    config: defaultConfigByType[normalizedType] || {},
  };
}

function renameNodeReferences(edges, stateMap, previousKey, nextKey) {
  const nextEdges = edges.map((edge) => ({
    ...edge,
    from: edge.from === previousKey ? nextKey : edge.from,
    to: edge.to === previousKey ? nextKey : edge.to,
  }));
  const nextStateMap = Object.fromEntries(
    Object.entries(stateMap || {}).map(([stage, nodeKey]) => {
      if (Array.isArray(nodeKey)) {
        return [stage, nodeKey.map((item) => (item === previousKey ? nextKey : item))];
      }
      return [stage, nodeKey === previousKey ? nextKey : nodeKey];
    })
  );

  return { nextEdges, nextStateMap };
}

function VisualBuilder({
  graph,
  stateMap,
  mcp,
  onGraphChange,
  onSelectionChange,
  onValidationChange,
}) {
  const reactFlow = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const canvasRef = useRef(null);
  const [workflowNodes, setWorkflowNodes] = useState(Array.isArray(graph?.nodes) ? graph.nodes : []);
  const [workflowEdges, setWorkflowEdges] = useState(Array.isArray(graph?.edges) ? graph.edges : []);
  const [workflowStateMap, setWorkflowStateMap] = useState(stateMap || {});
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [selectedEdgeId, setSelectedEdgeId] = useState("");
  const [draftNodeType, setDraftNodeType] = useState(DEFAULT_NODE_TYPE);
  const [rfNodes, setRfNodes] = useState(() => toFlowNodes(workflowNodes, workflowEdges));
  const nodeValidationByKey = useMemo(() => Object.fromEntries(
    workflowNodes.map((node) => [node.key, validateNode(node, workflowNodes, mcp)])
  ), [workflowNodes, mcp]);
  const edgeValidationByKey = useMemo(() => Object.fromEntries(
    workflowEdges.map((edge, index) => [edgeKey(edge, index), validateEdge(edge, index, workflowNodes, workflowEdges)])
  ), [workflowNodes, workflowEdges]);
  const workflowIssues = useMemo(() => {
    const nodeIssues = workflowNodes.flatMap((node) => (
      (nodeValidationByKey[node.key] || []).map((issue) => ({
        scope: "node",
        key: node.key,
        message: issue,
      }))
    ));
    const edgeIssues = workflowEdges.flatMap((edge, index) => {
      const currentEdgeKey = edgeKey(edge, index);
      return (edgeValidationByKey[currentEdgeKey] || []).map((issue) => ({
        scope: "edge",
        key: currentEdgeKey,
        message: issue,
      }));
    });

    const stateMapIssues = STATE_MAP_STAGES.flatMap((stage) => {
      const rawValue = workflowStateMap?.[stage];
      const mappedNodeKeys = Array.isArray(rawValue)
        ? rawValue.map((item) => String(item || "").trim()).filter(Boolean)
        : String(rawValue || "").trim()
          ? [String(rawValue || "").trim()]
          : [];
      if (!mappedNodeKeys.length) {
        return [];
      }
      return mappedNodeKeys.flatMap((mappedNodeKey) => {
        const exists = workflowNodes.some((node) => String(node?.key || "").trim() === mappedNodeKey);
        return exists ? [] : [{
          scope: "stateMap",
          key: stage,
          message: `State map '${stage}' references missing node '${mappedNodeKey}'.`,
        }];
      });
    });

    return [...nodeIssues, ...edgeIssues, ...stateMapIssues];
  }, [workflowNodes, workflowEdges, workflowStateMap, nodeValidationByKey, edgeValidationByKey]);
  const [rfEdges, setRfEdges] = useState(() => toFlowEdges(workflowEdges, edgeValidationByKey));
  const nodesWithValidation = useMemo(
    () => workflowNodes.map((node) => ({
      ...node,
      validationIssues: nodeValidationByKey[node.key] || [],
    })),
    [workflowNodes, nodeValidationByKey]
  );
  const nodeTypes = useMemo(() => ({ workflowNode: WorkflowCanvasNode }), []);
  const edgeTypes = useMemo(() => ({ workflowEdge: WorkflowCanvasEdge }), []);

  const applySelection = (nextNodeId = "", nextEdgeId = "") => {
    setSelectedNodeId(nextNodeId);
    setSelectedEdgeId(nextEdgeId);
    if (typeof onSelectionChange === "function") {
      onSelectionChange({ nodeKey: nextNodeId, edgeKey: nextEdgeId });
    }
  };

  useEffect(() => {
    setWorkflowNodes(Array.isArray(graph?.nodes) ? graph.nodes : []);
    setWorkflowEdges(Array.isArray(graph?.edges) ? graph.edges : []);
    setWorkflowStateMap(stateMap || {});
  }, [graph?.nodes, graph?.edges, stateMap]);

  useEffect(() => {
    setRfNodes(toFlowNodes(nodesWithValidation, workflowEdges));
  }, [nodesWithValidation, workflowEdges]);

  useEffect(() => {
    setRfEdges(toFlowEdges(workflowEdges, edgeValidationByKey));
  }, [workflowEdges, edgeValidationByKey]);

  useEffect(() => {
    if (typeof onValidationChange !== "function") {
      return;
    }

    onValidationChange({
      issues: workflowIssues,
      issueCount: workflowIssues.length,
      nodeValidationByKey,
      edgeValidationByKey,
      canPublish: workflowIssues.length === 0,
    });
  }, [workflowIssues, nodeValidationByKey, edgeValidationByKey, onValidationChange]);

  useEffect(() => {
    if (!nodesInitialized || !rfNodes.length) {
      return;
    }

    const fit = () => {
      reactFlow.fitView({
        padding: 0.22,
        includeHiddenNodes: true,
        duration: 0,
      });
    };

    const rafHandle = requestAnimationFrame(fit);
    const timeoutA = setTimeout(fit, 120);
    const timeoutB = setTimeout(fit, 320);
    const timeoutC = setTimeout(fit, 700);

    let resizeObserver = null;
    if (canvasRef.current && typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        fit();
      });
      resizeObserver.observe(canvasRef.current);
    }

    return () => {
      cancelAnimationFrame(rafHandle);
      clearTimeout(timeoutA);
      clearTimeout(timeoutB);
      clearTimeout(timeoutC);
      resizeObserver?.disconnect();
    };
  }, [reactFlow, nodesInitialized, rfNodes.length]);

  const publish = (nextNodes, nextEdges, nextStateMap) => {
    onGraphChange({
      nodes: nextNodes,
      edges: nextEdges,
      stateMap: nextStateMap,
    });
  };

  const updateGraph = (nextNodes, nextEdges, nextStateMap = workflowStateMap) => {
    setWorkflowNodes(nextNodes);
    setWorkflowEdges(nextEdges);
    setWorkflowStateMap(nextStateMap);
    publish(nextNodes, nextEdges, nextStateMap);
  };

  const handleNodesChange = (changes) => {
    setRfNodes((current) => {
      const nextFlowNodes = applyNodeChanges(changes, current);
      const nextNodes = mergeFlowNodes(nextFlowNodes, workflowNodes);
      setWorkflowNodes(nextNodes);
      publish(nextNodes, workflowEdges, workflowStateMap);
      return nextFlowNodes;
    });
  };

  const handleEdgesChange = (changes) => {
    setRfEdges((current) => {
      const nextFlowEdges = applyEdgeChanges(changes, current);
      const nextEdges = mergeFlowEdges(nextFlowEdges, workflowEdges);
      setWorkflowEdges(nextEdges);
      publish(workflowNodes, nextEdges, workflowStateMap);
      return nextFlowEdges;
    });
  };

  const handleConnect = (connection) => {
    const sourceNode = workflowNodes.find((n) => n.key === connection.source);
    const routerEdgeKey =
      sourceNode?.type === "llm_router" && connection.sourceHandle && connection.sourceHandle !== "default"
        ? connection.sourceHandle
        : null;
    const nextEdge = buildWorkflowEdge(workflowEdges, connection.source, connection.target, routerEdgeKey);
    if (!nextEdge) {
      return;
    }
    const nextEdges = [...workflowEdges, nextEdge];
    updateGraph(workflowNodes, nextEdges);
    applySelection("", nextEdge.key);
  };

  const handleReconnect = (oldEdge, connection) => {
    setRfEdges((current) => {
      const nextFlowEdges = reconnectEdge(oldEdge, connection, current);
      const nextEdges = mergeFlowEdges(nextFlowEdges, workflowEdges);
      setWorkflowEdges(nextEdges);
      publish(workflowNodes, nextEdges, workflowStateMap);
      return nextFlowEdges;
    });
  };

  const handleSelectionChange = ({ nodes: selectedNodes, edges: selectedEdges }) => {
    const nodeId = selectedNodes[0]?.id || "";
    const edgeId = selectedEdges[0]?.id || "";
    if (nodeId || edgeId) {
      applySelection(nodeId, edgeId);
    }
  };

  const handleAddNode = (type = draftNodeType) => {
    if (type === "start" && workflowNodes.some((node) => node.type === "start")) {
      return;
    }
    const nextNode = createWorkflowNode(type, workflowNodes);
    const nextNodes = [...workflowNodes, nextNode];
    updateGraph(nextNodes, workflowEdges);
    applySelection(nextNode.key, "");
  };

  const handleAddEdge = () => {
    if (workflowNodes.length < 2) {
      return;
    }

    const sourceNode = workflowNodes.find((node) => node.key === selectedNodeId) || workflowNodes[0];
    const targetNode = workflowNodes.find((node) => node.key !== sourceNode.key) || workflowNodes[1];
    if (!sourceNode || !targetNode) {
      return;
    }

    const nextEdge = buildWorkflowEdge(workflowEdges, sourceNode.key, targetNode.key);
    if (!nextEdge) {
      return;
    }
    const nextEdges = [...workflowEdges, nextEdge];
    updateGraph(workflowNodes, nextEdges);
    applySelection("", nextEdge.key);
  };

  const handleCreateEdge = (from, to) => {
    const nextEdge = buildWorkflowEdge(workflowEdges, from, to);
    if (!nextEdge) {
      return;
    }
    const nextEdges = [...workflowEdges, nextEdge];
    updateGraph(workflowNodes, nextEdges);
    applySelection("", nextEdge.key);
  };

  const handleRemoveSelection = () => {
    if (selectedNodeId) {
      const nextNodes = workflowNodes.filter((node) => node.key !== selectedNodeId);
      const nextEdges = workflowEdges.filter((edge) => edge.from !== selectedNodeId && edge.to !== selectedNodeId);
      const nextStateMap = Object.fromEntries(
        Object.entries(workflowStateMap || {}).map(([stage, nodeKey]) => {
          if (Array.isArray(nodeKey)) {
            const nextNodeKeys = nodeKey.filter((item) => item !== selectedNodeId);
            return [stage, nextNodeKeys];
          }
          return [stage, nodeKey];
        }).filter(([, nodeKey]) => Array.isArray(nodeKey) ? nodeKey.length > 0 : nodeKey !== selectedNodeId)
      );
      updateGraph(nextNodes, nextEdges, nextStateMap);
      applySelection(nextNodes[0]?.key || "", "");
      return;
    }

    if (selectedEdgeId) {
      const nextEdges = workflowEdges.filter((edge, index) => edgeKey(edge, index) !== selectedEdgeId);
      updateGraph(workflowNodes, nextEdges);
      applySelection("", nextEdges[0] ? edgeKey(nextEdges[0]) : "");
    }
  };

  const handleUpdateStateMap = (stage, nodeKey) => {
    const nextStateMap = { ...workflowStateMap, [stage]: nodeKey || undefined };
    if (!nodeKey) {
      delete nextStateMap[stage];
    }
    updateGraph(workflowNodes, workflowEdges, nextStateMap);
  };

  const handleUpdateNode = (currentKey, patch) => {
    const trimmedNextKey = String(patch.key ?? currentKey).trim();
    if (!trimmedNextKey) {
      return;
    }

    if (trimmedNextKey !== currentKey && workflowNodes.some((node) => node.key === trimmedNextKey)) {
      return;
    }

    let nextEdges = workflowEdges;
    let nextStateMap = workflowStateMap;
    if (trimmedNextKey !== currentKey) {
      const renamed = renameNodeReferences(workflowEdges, workflowStateMap, currentKey, trimmedNextKey);
      nextEdges = renamed.nextEdges;
      nextStateMap = renamed.nextStateMap;
    }

    // Sync router route edgeKeys → edge keys when routes config changes
    const currentNode = workflowNodes.find((n) => n.key === currentKey);
    if (
      currentNode?.type === "llm_router"
      && patch.config?.routes
      && Array.isArray(patch.config.routes)
      && Array.isArray(currentNode.config?.routes)
    ) {
      const oldRoutes = currentNode.config.routes;
      const newRoutes = patch.config.routes;
      newRoutes.forEach((newRoute, i) => {
        const oldEdgeKey = (oldRoutes[i]?.edgeKey || `route-${i}`).trim();
        const newEdgeKey = (newRoute.edgeKey || "").trim();
        if (newEdgeKey && newEdgeKey !== oldEdgeKey) {
          nextEdges = nextEdges.map((edge, idx) =>
            edgeKey(edge, idx) === oldEdgeKey ? { ...edge, key: newEdgeKey } : edge,
          );
        }
      });
    }

    const nextNodes = workflowNodes.map((node) => {
      if (node.key !== currentKey) {
        return node;
      }

      const nextNode = {
        ...node,
        key: trimmedNextKey,
        label: patch.label ?? node.label ?? "",
        type: patch.type ?? node.type ?? DEFAULT_NODE_TYPE,
        config: patch.config ?? node.config ?? {},
      };

      if (patch.stage !== undefined) {
        if (patch.stage) {
          nextNode.stage = patch.stage;
        } else {
          delete nextNode.stage;
        }
      }

      return nextNode;
    });

    updateGraph(nextNodes, nextEdges, nextStateMap);
    if (trimmedNextKey !== currentKey) {
      applySelection(trimmedNextKey, selectedEdgeId);
    }
  };

  const handleUpdateEdge = (currentEdgeKey, patch) => {
    const trimmedKey = patch.key !== undefined ? String(patch.key || "").trim() : undefined;
    if (
      trimmedKey
      && trimmedKey !== currentEdgeKey
      && workflowEdges.some((edge, index) => edgeKey(edge, index) === trimmedKey)
    ) {
      return;
    }

    const nextEdges = workflowEdges.map((edge, index) => {
      if (edgeKey(edge, index) !== currentEdgeKey) {
        return edge;
      }

      const nextEdge = {
        ...edge,
        ...(trimmedKey !== undefined ? { key: trimmedKey } : {}),
        ...(patch.from !== undefined ? { from: patch.from } : {}),
        ...(patch.to !== undefined ? { to: patch.to } : {}),
      };

      if (patch.condition !== undefined) {
        if (patch.condition && Object.keys(patch.condition).length) {
          nextEdge.condition = patch.condition;
        } else {
          delete nextEdge.condition;
        }
      }

      return nextEdge;
    });

    updateGraph(workflowNodes, nextEdges);
    if (trimmedKey && trimmedKey !== currentEdgeKey) {
      applySelection(selectedNodeId, trimmedKey);
    }
  };

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.key === "Delete" || event.key === "Backspace") && !event.metaKey && !event.ctrlKey) {
        const target = event.target;
        const tagName = target?.tagName || "";
        if (tagName === "INPUT" || tagName === "TEXTAREA" || target?.isContentEditable) {
          return;
        }
        if (selectedNodeId || selectedEdgeId) {
          event.preventDefault();
          handleRemoveSelection();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedNodeId, selectedEdgeId, workflowNodes, workflowEdges, workflowStateMap]);

  return (
    <div className="workflow-builder-shell">
      <WorkflowPalette
        draftNodeType={draftNodeType}
        workflowNodes={workflowNodes}
        onDraftNodeTypeChange={setDraftNodeType}
        onAddNode={handleAddNode}
      />

      <div className="workflow-builder-toolbar">
        <div className={`workflow-builder-status-pill${workflowIssues.length ? " workflow-builder-status-pill-invalid" : ""}`}>
          {workflowIssues.length ? `${workflowIssues.length} issue${workflowIssues.length === 1 ? "" : "s"}` : "Ready to publish"}
        </div>
        <button
          type="button"
          className="workflow-builder-btn workflow-builder-btn-secondary"
          onClick={handleAddEdge}
          disabled={workflowNodes.length < 2}
        >
          Add Edge
        </button>
        <button
          type="button"
          className="workflow-builder-btn workflow-builder-btn-secondary"
          onClick={handleRemoveSelection}
          disabled={!selectedNodeId && !selectedEdgeId}
        >
          Remove Selected
        </button>
        <div className="workflow-builder-hint">
          Drag from the right handle of one node to the left handle of another, or use Add Edge. Delete removes the selected node or edge.
        </div>
      </div>

      <div className="workflow-builder-layout">
        <div className="workflow-builder-canvas" ref={canvasRef}>
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={{ padding: 0.22 }}
            defaultEdgeOptions={{ animated: false }}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
            onConnect={handleConnect}
            onReconnect={handleReconnect}
            onSelectionChange={handleSelectionChange}
            onNodeClick={(_event, node) => applySelection(String(node?.id || ""), "")}
            onEdgeClick={(_event, edge) => applySelection("", String(edge?.id || ""))}
            onPaneClick={() => applySelection("", "")}
            elementsSelectable
            edgesReconnectable
            elevateEdgesOnSelect
            selectNodesOnDrag={false}
            panOnScroll
          >
            <svg width="0" height="0" style={{ position: "absolute" }}>
              <defs>
                <marker
                  id="workflow-edge-arrow"
                  markerWidth="14"
                  markerHeight="14"
                  viewBox="-2 -2 14 14"
                  refX="10"
                  refY="5"
                  orient="auto"
                  markerUnits="strokeWidth"
                >
                  <path d="M0,0 L0,10 L10,5 z" fill="rgba(144, 228, 255, 0.92)" />
                </marker>
                <marker
                  id="workflow-edge-arrow-conditional"
                  markerWidth="14"
                  markerHeight="14"
                  viewBox="-2 -2 14 14"
                  refX="10"
                  refY="5"
                  orient="auto"
                  markerUnits="strokeWidth"
                >
                  <path d="M0,0 L0,10 L10,5 z" fill="rgba(255, 205, 110, 0.95)" />
                </marker>
              </defs>
            </svg>
            <WorkflowManualEdges
              nodes={rfNodes}
              edges={rfEdges}
              selectedEdgeId={selectedEdgeId}
              onSelectEdge={(edgeId) => applySelection("", edgeId)}
            />
            <Background gap={20} size={1} color="rgba(151, 238, 255, 0.10)" />
            <MiniMap
              pannable
              zoomable
              className="workflow-builder-minimap"
              nodeStrokeColor={() => "rgba(146, 235, 255, 0.75)"}
              nodeColor={() => "rgba(13, 20, 35, 0.95)"}
            />
            <Controls className="workflow-builder-controls" />
          </ReactFlow>
        </div>
      </div>

      <div className="workflow-builder-panel workflow-builder-panel-issues">
        <div className="workflow-builder-panel-title">Workflow Issues</div>
        {!workflowIssues.length ? (
          <div className="workflow-builder-success">No validation issues.</div>
        ) : (
          <div className="workflow-builder-error-list">
            {workflowIssues.map((issue, index) => (
              <div key={`${issue.scope}-${issue.key}-${index}`} className="workflow-builder-error">
                [{issue.scope}:{issue.key}] {issue.message}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="workflow-builder-panel workflow-builder-panel-state-map">
        <div className="workflow-builder-panel-title">State Map</div>
        <div className="workflow-builder-fields">
          {STATE_MAP_STAGES.map((stage) => (
            <label key={stage} className="workflow-builder-field">
              <span>{stage}</span>
              <select
                value={workflowStateMap?.[stage] || ""}
                onChange={(event) => handleUpdateStateMap(stage, event.target.value)}
              >
                <option value="">none</option>
                {workflowNodes.map((node) => (
                  <option key={node.key} value={node.key}>{node.key}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>

      <WorkflowInspector
        nodes={workflowNodes}
        edges={workflowEdges}
        edgeKey={edgeKey}
        mcp={mcp}
        nodeValidationByKey={nodeValidationByKey}
        edgeValidationByKey={edgeValidationByKey}
        selectedNodeId={selectedNodeId}
        selectedEdgeId={selectedEdgeId}
        onUpdateNode={handleUpdateNode}
        onUpdateEdge={handleUpdateEdge}
        onCreateEdge={handleCreateEdge}
      />
    </div>
  );
}

function createVisualBuilderBridge() {
  let root = null;
  let rootElement = null;

  function unmount() {
    if (root) {
      root.unmount();
      root = null;
      rootElement = null;
    }
  }

  function mount({ element, graph, stateMap, mcp, onGraphChange, onSelectionChange, onValidationChange }) {
    if (!element) {
      return;
    }

    if (rootElement !== element) {
      unmount();
      rootElement = element;
      root = createRoot(element);
    }

    root.render(
      <React.StrictMode>
        <ReactFlowProvider>
          <VisualBuilder
            graph={graph}
            stateMap={stateMap}
            mcp={mcp}
            onGraphChange={onGraphChange}
            onSelectionChange={onSelectionChange}
            onValidationChange={onValidationChange}
          />
        </ReactFlowProvider>
      </React.StrictMode>
    );
  }

  return { mount, unmount };
}

window.TaskWorkflowVisualBuilder = createVisualBuilderBridge();
