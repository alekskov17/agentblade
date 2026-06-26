import React from "react";
import { NODE_TYPES, NODE_TYPE_PRESETS, descriptionFromType, titleFromType } from "../constants.js";

export function WorkflowPalette({
  draftNodeType,
  workflowNodes,
  onDraftNodeTypeChange,
  onAddNode,
}) {
  return (
    <>
      <div className="workflow-builder-toolbar">
        <button type="button" className="workflow-builder-btn" onClick={() => onAddNode(draftNodeType)}>Add Node</button>
        <select
          className="workflow-builder-inline-select"
          value={draftNodeType}
          onChange={(event) => onDraftNodeTypeChange(event.target.value)}
        >
          {NODE_TYPES.map((type) => (
            <option key={type} value={type}>{type}</option>
          ))}
        </select>
      </div>

      <div className="workflow-builder-palette">
        {NODE_TYPE_PRESETS.map((type) => (
          <button
            key={type}
            type="button"
            className={`workflow-builder-palette-btn${draftNodeType === type ? " workflow-builder-palette-btn-active" : ""}`}
            onClick={() => {
              onDraftNodeTypeChange(type);
              onAddNode(type);
            }}
            disabled={type === "start" && workflowNodes.some((node) => node.type === "start")}
            title={descriptionFromType(type)}
          >
            <span className="workflow-builder-palette-btn-title">{titleFromType(type)}</span>
            <span className="workflow-builder-palette-btn-copy">{descriptionFromType(type)}</span>
          </button>
        ))}
      </div>
    </>
  );
}
