import React from "react";

export function UserInputNodeForm({ config, patchNodeConfig, hasNodeFieldIssue }) {
  return (
    <>
      <label className={`workflow-builder-field workflow-builder-field-full${hasNodeFieldIssue?.("prompt") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Prompt</span>
        <textarea
          value={config.prompt || ""}
          onChange={(event) => patchNodeConfig({ prompt: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("expectedAction") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Expected Action</span>
        <input
          value={config.expectedAction || ""}
          onChange={(event) => patchNodeConfig({ expectedAction: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("waitingReason") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Waiting Reason</span>
        <input
          value={config.waitingReason || ""}
          onChange={(event) => patchNodeConfig({ waitingReason: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("taskStage") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Task Stage</span>
        <input
          value={config.taskStage || ""}
          onChange={(event) => patchNodeConfig({ taskStage: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("taskStatus") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Task Status</span>
        <input
          value={config.taskStatus || ""}
          onChange={(event) => patchNodeConfig({ taskStatus: event.target.value })}
        />
      </label>
    </>
  );
}
