import React from "react";

export function SubagentNodeForm({
  config,
  hasNodeFieldIssue,
  nodeTaskDraft,
  nodeTaskError,
  nodeContextDraft,
  nodeContextError,
  patchNodeConfig,
  handleNodeJsonField,
  setNodeTaskDraft,
  setNodeTaskError,
  setNodeContextDraft,
  setNodeContextError,
}) {
  return (
    <>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("storeAs") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Store As</span>
        <input
          value={config.storeAs || ""}
          onChange={(event) => patchNodeConfig({ storeAs: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("model") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Model</span>
        <input
          value={config.model || ""}
          onChange={(event) => patchNodeConfig({ model: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("maxOutputTokens") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Max Output Tokens</span>
        <input
          type="number"
          value={config.maxOutputTokens ?? ""}
          onChange={(event) => patchNodeConfig({
            maxOutputTokens: event.target.value ? Number(event.target.value) : undefined,
          })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("maxSubagentsPerRun") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Max Subagents Per Run</span>
        <input
          type="number"
          value={config.maxSubagentsPerRun ?? ""}
          onChange={(event) => patchNodeConfig({
            maxSubagentsPerRun: event.target.value ? Number(event.target.value) : undefined,
          })}
        />
      </label>
      <label className={`workflow-builder-field workflow-builder-field-full${hasNodeFieldIssue?.("prompt") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Prompt</span>
        <textarea
          value={config.prompt || ""}
          onChange={(event) => patchNodeConfig({ prompt: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field workflow-builder-field-full${nodeTaskError ? " workflow-builder-field-invalid" : ""}`}>
        <span>Task JSON</span>
        <textarea
          value={nodeTaskDraft}
          onChange={(event) => handleNodeJsonField({
            value: event.target.value,
            setter: setNodeTaskDraft,
            errorSetter: setNodeTaskError,
            configKey: "task",
            emptyValue: {},
            objectOnly: true,
          })}
        />
      </label>
      {nodeTaskError ? <div className="workflow-builder-error">{nodeTaskError}</div> : null}
      <label className={`workflow-builder-field workflow-builder-field-full${nodeContextError ? " workflow-builder-field-invalid" : ""}`}>
        <span>Context JSON</span>
        <textarea
          value={nodeContextDraft}
          onChange={(event) => handleNodeJsonField({
            value: event.target.value,
            setter: setNodeContextDraft,
            errorSetter: setNodeContextError,
            configKey: "context",
            emptyValue: {},
            objectOnly: true,
          })}
        />
      </label>
      {nodeContextError ? <div className="workflow-builder-error">{nodeContextError}</div> : null}
    </>
  );
}
