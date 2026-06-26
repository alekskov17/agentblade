import React from "react";

export function LlmPromptNodeForm({ config, patchNodeConfig, hasNodeFieldIssue }) {
  return (
    <>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("storeAs") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Store As</span>
        <input
          value={config.storeAs || ""}
          onChange={(event) => patchNodeConfig({ storeAs: event.target.value })}
        />
      </label>
      <label className={`workflow-builder-field workflow-builder-field-full${hasNodeFieldIssue?.("prompt") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Prompt</span>
        <textarea
          value={config.prompt || ""}
          onChange={(event) => patchNodeConfig({ prompt: event.target.value })}
        />
      </label>
    </>
  );
}
