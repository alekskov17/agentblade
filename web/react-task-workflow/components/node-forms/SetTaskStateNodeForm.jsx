import React from "react";

export function SetTaskStateNodeForm({ config, patchNodeConfig, hasNodeFieldIssue }) {
  return (
    <>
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
      <label className={`workflow-builder-field workflow-builder-field-full${hasNodeFieldIssue?.("currentStep") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Current Step</span>
        <textarea
          value={config.currentStep || ""}
          onChange={(event) => patchNodeConfig({ currentStep: event.target.value })}
        />
      </label>
    </>
  );
}
