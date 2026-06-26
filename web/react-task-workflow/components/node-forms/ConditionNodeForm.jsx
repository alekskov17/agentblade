import React from "react";

export function ConditionNodeForm({
  config,
  hasNodeFieldIssue,
  nodeValueDraft,
  nodeValueError,
  patchNodeConfig,
  handleNodeJsonField,
  setNodeValueDraft,
  setNodeValueError,
}) {
  return (
    <>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("path") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Path</span>
        <input
          value={config.path || ""}
          onChange={(event) => patchNodeConfig({ path: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("operator") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Operator</span>
        <input
          value={config.operator || ""}
          onChange={(event) => patchNodeConfig({ operator: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field workflow-builder-field-full${nodeValueError ? " workflow-builder-field-invalid" : ""}`}>
        <span>Expected Value JSON</span>
        <textarea
          value={nodeValueDraft}
          onChange={(event) => handleNodeJsonField({
            value: event.target.value,
            setter: setNodeValueDraft,
            errorSetter: setNodeValueError,
            configKey: "value",
            emptyValue: "",
          })}
        />
      </label>
      {nodeValueError ? <div className="workflow-builder-error">{nodeValueError}</div> : null}
    </>
  );
}
