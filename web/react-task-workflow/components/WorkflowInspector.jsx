import React, { useEffect, useState } from "react";
import {
  DEFAULT_NODE_TYPE,
  EDGE_CONDITION_OPERATORS,
  NODE_TYPES,
  STAGE_OPTIONS,
  formatJson,
  parseJsonValue,
  parseObjectJson,
} from "../constants.js";
import { WorkflowNodeForms } from "./WorkflowNodeForms.jsx";

export function WorkflowInspector({
  nodes,
  edges,
  edgeKey,
  mcp,
  nodeValidationByKey,
  edgeValidationByKey,
  selectedNodeId,
  selectedEdgeId,
  onUpdateNode,
  onUpdateEdge,
  onCreateEdge,
}) {
  const selectedNode = nodes.find((node) => node.key === selectedNodeId) || null;
  const selectedEdgeIndex = edges.findIndex((edge, index) => edgeKey(edge, index) === selectedEdgeId);
  const selectedEdge = selectedEdgeIndex >= 0 ? edges[selectedEdgeIndex] : null;
  const selectedEdgeResolvedKey = selectedEdge ? edgeKey(selectedEdge, selectedEdgeIndex) : "";
  const selectedNodeIssues = selectedNode ? (nodeValidationByKey?.[selectedNode.key] || []) : [];
  const selectedEdgeIssues = selectedEdge ? (edgeValidationByKey?.[selectedEdgeResolvedKey] || []) : [];
  const [draftEdgeFrom, setDraftEdgeFrom] = useState("");
  const [draftEdgeTo, setDraftEdgeTo] = useState("");
  const [edgeValueDraft, setEdgeValueDraft] = useState("");
  const [edgeValueError, setEdgeValueError] = useState("");
  const [edgeValuesDraft, setEdgeValuesDraft] = useState("[]");
  const [edgeValuesError, setEdgeValuesError] = useState("");
  const [nodeConfigDraft, setNodeConfigDraft] = useState("{}");
  const [nodeConfigError, setNodeConfigError] = useState("");
  const [nodeValueDraft, setNodeValueDraft] = useState("");
  const [nodeValueError, setNodeValueError] = useState("");
  const [nodeArgumentsDraft, setNodeArgumentsDraft] = useState("{}");
  const [nodeArgumentsError, setNodeArgumentsError] = useState("");
  const [nodeTaskDraft, setNodeTaskDraft] = useState("{}");
  const [nodeTaskError, setNodeTaskError] = useState("");
  const [nodeContextDraft, setNodeContextDraft] = useState("{}");
  const [nodeContextError, setNodeContextError] = useState("");
  const [edgeConditionDraft, setEdgeConditionDraft] = useState("{}");
  const [edgeConditionError, setEdgeConditionError] = useState("");
  const selectedNodeConfig = selectedNode?.config && typeof selectedNode.config === "object" && !Array.isArray(selectedNode.config)
    ? selectedNode.config
    : {};
  const hasNodeFieldIssue = (fieldName) => {
    const field = String(fieldName || "").trim();
    if (!field) {
      return false;
    }

    return selectedNodeIssues.some((issue) => {
      if (field === "key") return issue.includes("Node key");
      if (field === "type") return issue.includes("Node type");
      if (field === "prompt") return issue.includes("Prompt is required");
      if (field === "path") return issue.includes("Condition path");
      if (field === "operator") return issue.includes("Condition operator");
      if (["taskStage", "taskStatus", "currentStep"].includes(field)) return issue.includes("At least one task state field is required");
      if (field === "serverName") return issue.includes("MCP server is required");
      if (field === "toolName") return issue.includes("MCP tool is required");
      return false;
    });
  };
  const hasMcpArgumentIssue = (fieldName) => selectedNodeIssues.some((issue) => issue.includes(`Required MCP argument missing: ${fieldName}`));
  const hasEdgeFieldIssue = (fieldName) => {
    const field = String(fieldName || "").trim();
    if (!field) {
      return false;
    }

    return selectedEdgeIssues.some((issue) => {
      if (field === "key") return issue.includes("Edge key");
      if (field === "from") return issue.includes("Source node") || issue.includes("Finish node cannot have outgoing edges") || issue.includes("Duplicate edge") || issue.includes("cannot connect node to itself");
      if (field === "to") return issue.includes("Target node") || issue.includes("Duplicate edge") || issue.includes("cannot connect node to itself");
      if (field === "condition.op") return issue.includes("Unsupported edge operator");
      if (field === "condition.path") return issue.includes("Condition path is required");
      if (field === "condition.value") return issue.includes("Condition value is required");
      if (field === "condition.values") return issue.includes("Condition values array is required");
      return false;
    });
  };

  useEffect(() => {
    setNodeConfigDraft(formatJson(selectedNode?.config, {}));
    setNodeConfigError("");
    setNodeValueDraft(formatJson(selectedNode?.config?.value, ""));
    setNodeValueError("");
    setNodeArgumentsDraft(formatJson(selectedNode?.config?.arguments, {}));
    setNodeArgumentsError("");
    setNodeTaskDraft(formatJson(selectedNode?.config?.task, {}));
    setNodeTaskError("");
    setNodeContextDraft(formatJson(selectedNode?.config?.context, {}));
    setNodeContextError("");
  }, [selectedNodeId, selectedNode?.config]);

  useEffect(() => {
    setEdgeConditionDraft(formatJson(selectedEdge?.condition, {}));
    setEdgeConditionError("");
    setEdgeValueDraft(formatJson(selectedEdge?.condition?.value, ""));
    setEdgeValueError("");
    setEdgeValuesDraft(formatJson(selectedEdge?.condition?.values, []));
    setEdgeValuesError("");
  }, [selectedEdgeId, selectedEdge?.condition]);

  useEffect(() => {
    setDraftEdgeFrom(selectedEdge?.from || selectedNode?.key || nodes[0]?.key || "");
    setDraftEdgeTo(selectedEdge?.to || nodes.find((node) => node.key !== (selectedNode?.key || ""))?.key || nodes[1]?.key || "");
  }, [selectedEdgeId, selectedEdge?.from, selectedEdge?.to, selectedNode?.key, nodes]);

  const handleNodeConfigChange = (value) => {
    setNodeConfigDraft(value);
    const parsed = parseObjectJson(value, {});
    setNodeConfigError(parsed.error);
    if (!parsed.error && selectedNode) {
      onUpdateNode(selectedNode.key, { config: parsed.value });
    }
  };

  const patchNodeConfig = (patch) => {
    if (!selectedNode) {
      return;
    }

    const nextConfig = {
      ...selectedNodeConfig,
      ...patch,
    };

    Object.keys(nextConfig).forEach((key) => {
      const value = nextConfig[key];
      if (value === undefined || value === null || value === "") {
        delete nextConfig[key];
      }
    });

    onUpdateNode(selectedNode.key, { config: nextConfig });
    setNodeConfigDraft(formatJson(nextConfig, {}));
    setNodeConfigError("");
  };

  const handleNodeJsonField = ({
    value,
    setter,
    errorSetter,
    configKey,
    emptyValue,
    objectOnly = false,
  }) => {
    setter(value);
    const parsed = objectOnly ? parseObjectJson(value, emptyValue) : parseJsonValue(value, emptyValue);
    errorSetter(parsed.error);
    if (!parsed.error) {
      patchNodeConfig({ [configKey]: parsed.value });
    }
  };

  const handleEdgeConditionChange = (value) => {
    setEdgeConditionDraft(value);
    const trimmed = String(value || "").trim();
    if (!trimmed) {
      setEdgeConditionError("");
      if (selectedEdge) {
        onUpdateEdge(selectedEdgeResolvedKey, { condition: null });
      }
      return;
    }

    const parsed = parseObjectJson(value, {});
    setEdgeConditionError(parsed.error);
    if (!parsed.error && selectedEdge) {
      onUpdateEdge(selectedEdgeResolvedKey, { condition: parsed.value });
    }
  };

  const patchEdgeCondition = (patch) => {
    if (!selectedEdge) {
      return;
    }

    const nextCondition = {
      ...(selectedEdge.condition && typeof selectedEdge.condition === "object" ? selectedEdge.condition : {}),
      ...patch,
    };

    Object.keys(nextCondition).forEach((key) => {
      const value = nextCondition[key];
      if (value === undefined || value === null || value === "") {
        delete nextCondition[key];
      }
      if (key === "values" && Array.isArray(value) && !value.length) {
        delete nextCondition[key];
      }
    });

    if (!nextCondition.op) {
      nextCondition.op = "always";
    }

    if (nextCondition.op !== "in") {
      delete nextCondition.values;
    }

    if (["always", "truthy", "falsy", "exists", "not_exists"].includes(nextCondition.op)) {
      delete nextCondition.value;
      delete nextCondition.values;
    }

    onUpdateEdge(selectedEdgeResolvedKey, { condition: nextCondition });
    setEdgeConditionDraft(formatJson(nextCondition, {}));
    setEdgeConditionError("");
  };

  const handleEdgeJsonField = ({
    value,
    setter,
    errorSetter,
    conditionKey,
    emptyValue,
    objectOnly = false,
  }) => {
    setter(value);
    const parsed = objectOnly ? parseObjectJson(value, emptyValue) : parseJsonValue(value, emptyValue);
    errorSetter(parsed.error);
    if (!parsed.error) {
      patchEdgeCondition({ [conditionKey]: parsed.value });
    }
  };

  return (
    <div className="workflow-builder-inspector">
      <div className="workflow-builder-panel">
        <div className="workflow-builder-panel-title">Node Inspector</div>
        <div className="workflow-builder-selection-summary">
          {selectedNode ? (
            <div className="workflow-builder-selection-pill">Selected: {selectedNode.key}</div>
          ) : (
            <div className="workflow-builder-selection-hint">No node selected</div>
          )}
        </div>
        {!selectedNode ? (
          <div className="workflow-builder-empty">Select a node on canvas.</div>
        ) : (
          <div className="workflow-builder-fields">
            <label className={`workflow-builder-field${hasNodeFieldIssue("key") ? " workflow-builder-field-invalid" : ""}`}>
              <span>Key</span>
              <input
                value={selectedNode.key || ""}
                onChange={(event) => onUpdateNode(selectedNode.key, { key: event.target.value })}
              />
            </label>
            <label className={`workflow-builder-field${hasNodeFieldIssue("type") ? " workflow-builder-field-invalid" : ""}`}>
              <span>Type</span>
              <select
                value={selectedNode.type || DEFAULT_NODE_TYPE}
                onChange={(event) => onUpdateNode(selectedNode.key, { type: event.target.value })}
              >
                {NODE_TYPES.map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </label>
            <label className="workflow-builder-field">
              <span>Label</span>
              <input
                value={selectedNode.label || ""}
                onChange={(event) => onUpdateNode(selectedNode.key, { label: event.target.value })}
              />
            </label>
            <label className="workflow-builder-field">
              <span>Stage</span>
              <select
                value={selectedNode.stage || ""}
                onChange={(event) => onUpdateNode(selectedNode.key, { stage: event.target.value })}
              >
                {STAGE_OPTIONS.map((stage) => (
                  <option key={stage || "none"} value={stage}>{stage || "none"}</option>
                ))}
              </select>
            </label>
            <WorkflowNodeForms
              selectedNode={selectedNode}
              config={selectedNodeConfig}
              mcpServers={Array.isArray(mcp?.servers) ? mcp.servers : []}
              mcpCatalogByServer={mcp?.catalogs || {}}
              hasNodeFieldIssue={hasNodeFieldIssue}
              hasMcpArgumentIssue={hasMcpArgumentIssue}
              nodeValueDraft={nodeValueDraft}
              nodeValueError={nodeValueError}
              nodeArgumentsDraft={nodeArgumentsDraft}
              nodeArgumentsError={nodeArgumentsError}
              nodeTaskDraft={nodeTaskDraft}
              nodeTaskError={nodeTaskError}
              nodeContextDraft={nodeContextDraft}
              nodeContextError={nodeContextError}
              patchNodeConfig={patchNodeConfig}
              handleNodeJsonField={handleNodeJsonField}
              setNodeValueDraft={setNodeValueDraft}
              setNodeArgumentsDraft={setNodeArgumentsDraft}
              setNodeTaskDraft={setNodeTaskDraft}
              setNodeContextDraft={setNodeContextDraft}
              setNodeValueError={setNodeValueError}
              setNodeArgumentsError={setNodeArgumentsError}
              setNodeTaskError={setNodeTaskError}
              setNodeContextError={setNodeContextError}
            />
            {selectedNodeIssues.length ? (
              <div className="workflow-builder-error-list workflow-builder-field-full">
                {selectedNodeIssues.map((issue, index) => (
                  <div key={`${selectedNode.key}-issue-${index}`} className="workflow-builder-error">{issue}</div>
                ))}
              </div>
            ) : null}
            <label className={`workflow-builder-field workflow-builder-field-full${nodeConfigError ? " workflow-builder-field-invalid" : ""}`}>
              <span>Raw Config JSON</span>
              <textarea
                value={nodeConfigDraft}
                onChange={(event) => handleNodeConfigChange(event.target.value)}
              />
            </label>
            {nodeConfigError ? <div className="workflow-builder-error">{nodeConfigError}</div> : null}
          </div>
        )}
      </div>

      <div className="workflow-builder-panel">
        <div className="workflow-builder-panel-title">Edge Inspector</div>
        <div className="workflow-builder-selection-summary">
          {selectedEdge ? (
            <div className="workflow-builder-selection-pill">Selected: {selectedEdgeResolvedKey}</div>
          ) : (
            <div className="workflow-builder-selection-hint">No edge selected</div>
          )}
        </div>
        <div className="workflow-builder-fields workflow-builder-fields-compact">
          <label className="workflow-builder-field">
            <span>Create From</span>
            <select
              value={draftEdgeFrom}
              onChange={(event) => setDraftEdgeFrom(event.target.value)}
            >
              <option value="">select node</option>
              {nodes.map((node) => (
                <option key={node.key} value={node.key}>{node.key}</option>
              ))}
            </select>
          </label>
          <label className="workflow-builder-field">
            <span>Create To</span>
            <select
              value={draftEdgeTo}
              onChange={(event) => setDraftEdgeTo(event.target.value)}
            >
              <option value="">select node</option>
              {nodes.map((node) => (
                <option key={node.key} value={node.key}>{node.key}</option>
              ))}
            </select>
          </label>
          <div className="workflow-builder-field workflow-builder-field-full">
            <button
              type="button"
              className="workflow-builder-btn"
              disabled={!draftEdgeFrom || !draftEdgeTo || draftEdgeFrom === draftEdgeTo}
              onClick={() => onCreateEdge(draftEdgeFrom, draftEdgeTo)}
            >
              Create Edge
            </button>
          </div>
        </div>
        {!selectedEdge ? (
          <div className="workflow-builder-empty">Select an edge on canvas.</div>
        ) : (
          <div className="workflow-builder-fields">
            <label className={`workflow-builder-field${hasEdgeFieldIssue("key") ? " workflow-builder-field-invalid" : ""}`}>
              <span>Key</span>
              <input
                value={selectedEdge.key || ""}
                onChange={(event) => onUpdateEdge(selectedEdgeResolvedKey, { key: event.target.value })}
              />
            </label>
            <label className={`workflow-builder-field${hasEdgeFieldIssue("from") ? " workflow-builder-field-invalid" : ""}`}>
              <span>From</span>
              <select
                value={selectedEdge.from || ""}
                onChange={(event) => onUpdateEdge(selectedEdgeResolvedKey, { from: event.target.value })}
              >
                {nodes.map((node) => (
                  <option key={node.key} value={node.key}>{node.key}</option>
                ))}
              </select>
            </label>
            <label className={`workflow-builder-field${hasEdgeFieldIssue("to") ? " workflow-builder-field-invalid" : ""}`}>
              <span>To</span>
              <select
                value={selectedEdge.to || ""}
                onChange={(event) => onUpdateEdge(selectedEdgeResolvedKey, { to: event.target.value })}
              >
                {nodes.map((node) => (
                  <option key={node.key} value={node.key}>{node.key}</option>
                ))}
              </select>
            </label>
            <label className={`workflow-builder-field${hasEdgeFieldIssue("condition.op") ? " workflow-builder-field-invalid" : ""}`}>
              <span>Operator</span>
              <select
                value={selectedEdge.condition?.op || "always"}
                onChange={(event) => patchEdgeCondition({ op: event.target.value })}
              >
                {EDGE_CONDITION_OPERATORS.map((operator) => (
                  <option key={operator} value={operator}>{operator}</option>
                ))}
              </select>
            </label>
            <label className={`workflow-builder-field${hasEdgeFieldIssue("condition.path") ? " workflow-builder-field-invalid" : ""}`}>
              <span>Path</span>
              <input
                value={selectedEdge.condition?.path || ""}
                placeholder="validationResult.verdict"
                onChange={(event) => patchEdgeCondition({ path: event.target.value })}
              />
            </label>
            {(selectedEdge.condition?.op || "always") === "in" ? (
              <>
                <label className={`workflow-builder-field workflow-builder-field-full${hasEdgeFieldIssue("condition.values") || edgeValuesError ? " workflow-builder-field-invalid" : ""}`}>
                  <span>Values JSON Array</span>
                  <textarea
                    value={edgeValuesDraft}
                    onChange={(event) => handleEdgeJsonField({
                      value: event.target.value,
                      setter: setEdgeValuesDraft,
                      errorSetter: setEdgeValuesError,
                      conditionKey: "values",
                      emptyValue: [],
                    })}
                  />
                </label>
                {edgeValuesError ? <div className="workflow-builder-error">{edgeValuesError}</div> : null}
              </>
            ) : !["always", "truthy", "falsy", "exists", "not_exists"].includes(selectedEdge.condition?.op || "always") ? (
              <>
                <label className={`workflow-builder-field workflow-builder-field-full${hasEdgeFieldIssue("condition.value") || edgeValueError ? " workflow-builder-field-invalid" : ""}`}>
                  <span>Value JSON</span>
                  <textarea
                    value={edgeValueDraft}
                    onChange={(event) => handleEdgeJsonField({
                      value: event.target.value,
                      setter: setEdgeValueDraft,
                      errorSetter: setEdgeValueError,
                      conditionKey: "value",
                      emptyValue: "",
                    })}
                  />
                </label>
                {edgeValueError ? <div className="workflow-builder-error">{edgeValueError}</div> : null}
              </>
            ) : null}
            {selectedEdgeIssues.length ? (
              <div className="workflow-builder-error-list workflow-builder-field-full">
                {selectedEdgeIssues.map((issue, index) => (
                  <div key={`${selectedEdgeResolvedKey}-issue-${index}`} className="workflow-builder-error">{issue}</div>
                ))}
              </div>
            ) : null}
            <label className={`workflow-builder-field workflow-builder-field-full${edgeConditionError ? " workflow-builder-field-invalid" : ""}`}>
              <span>Condition JSON</span>
              <textarea
                value={edgeConditionDraft}
                onChange={(event) => handleEdgeConditionChange(event.target.value)}
              />
            </label>
            {edgeConditionError ? <div className="workflow-builder-error">{edgeConditionError}</div> : null}
          </div>
        )}
      </div>
    </div>
  );
}
