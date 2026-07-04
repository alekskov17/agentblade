import React from "react";
import { LlmPromptNodeForm } from "./node-forms/LlmPromptNodeForm.jsx";
import { ConditionNodeForm } from "./node-forms/ConditionNodeForm.jsx";
import { SetTaskStateNodeForm } from "./node-forms/SetTaskStateNodeForm.jsx";
import { McpToolNodeForm } from "./node-forms/McpToolNodeForm.jsx";
import { SubagentNodeForm } from "./node-forms/SubagentNodeForm.jsx";
import { UserInputNodeForm } from "./node-forms/UserInputNodeForm.jsx";
import { AgentLoopNodeForm } from "./node-forms/AgentLoopNodeForm.jsx";
import { LlmRouterNodeForm } from "./node-forms/LlmRouterNodeForm.jsx";
import { WaitConditionNodeForm } from "./node-forms/WaitConditionNodeForm.jsx";
import { PortainerTemplateNodeForm } from "./node-forms/PortainerTemplateNodeForm.jsx";

export function WorkflowNodeForms({
  selectedNode,
  config,
  mcpServers,
  mcpCatalogByServer,
  hasNodeFieldIssue,
  hasMcpArgumentIssue,
  nodeValueDraft,
  nodeValueError,
  nodeArgumentsDraft,
  nodeArgumentsError,
  nodeTaskDraft,
  nodeTaskError,
  nodeContextDraft,
  nodeContextError,
  patchNodeConfig,
  handleNodeJsonField,
  setNodeValueDraft,
  setNodeArgumentsDraft,
  setNodeTaskDraft,
  setNodeContextDraft,
  setNodeValueError,
  setNodeArgumentsError,
  setNodeTaskError,
  setNodeContextError,
}) {
  if (!selectedNode) {
    return null;
  }

  if (selectedNode.type === "llm_prompt" || selectedNode.type === "validation_stage") {
    return (
      <LlmPromptNodeForm
        config={config}
        patchNodeConfig={patchNodeConfig}
        hasNodeFieldIssue={hasNodeFieldIssue}
      />
    );
  }

  if (selectedNode.type === "condition") {
    return (
      <ConditionNodeForm
        config={config}
        hasNodeFieldIssue={hasNodeFieldIssue}
        nodeValueDraft={nodeValueDraft}
        nodeValueError={nodeValueError}
        patchNodeConfig={patchNodeConfig}
        handleNodeJsonField={handleNodeJsonField}
        setNodeValueDraft={setNodeValueDraft}
        setNodeValueError={setNodeValueError}
      />
    );
  }

  if (selectedNode.type === "set_task_state") {
    return (
      <SetTaskStateNodeForm
        config={config}
        patchNodeConfig={patchNodeConfig}
        hasNodeFieldIssue={hasNodeFieldIssue}
      />
    );
  }

  if (selectedNode.type === "mcp_tool") {
    const selectedServerName = String(config.serverName || "").trim();
    const mcpTools = selectedServerName && mcpCatalogByServer?.[selectedServerName]
      ? mcpCatalogByServer[selectedServerName]
      : [];

    return (
      <McpToolNodeForm
        config={config}
        mcpServers={mcpServers}
        mcpTools={mcpTools}
        hasNodeFieldIssue={hasNodeFieldIssue}
        hasMcpArgumentIssue={hasMcpArgumentIssue}
        nodeArgumentsDraft={nodeArgumentsDraft}
        nodeArgumentsError={nodeArgumentsError}
        patchNodeConfig={patchNodeConfig}
        handleNodeJsonField={handleNodeJsonField}
        setNodeArgumentsDraft={setNodeArgumentsDraft}
        setNodeArgumentsError={setNodeArgumentsError}
      />
    );
  }

  if (
    selectedNode.type === "portainer_template_preflight"
    || selectedNode.type === "portainer_deploy_template"
    || selectedNode.type === "portainer_deploy_verify"
  ) {
    return (
      <PortainerTemplateNodeForm
        selectedNode={selectedNode}
        config={config}
        mcpServers={mcpServers}
        patchNodeConfig={patchNodeConfig}
        hasNodeFieldIssue={hasNodeFieldIssue}
      />
    );
  }

  if (selectedNode.type === "subagent") {
    return (
      <SubagentNodeForm
        config={config}
        hasNodeFieldIssue={hasNodeFieldIssue}
        nodeTaskDraft={nodeTaskDraft}
        nodeTaskError={nodeTaskError}
        nodeContextDraft={nodeContextDraft}
        nodeContextError={nodeContextError}
        patchNodeConfig={patchNodeConfig}
        handleNodeJsonField={handleNodeJsonField}
        setNodeTaskDraft={setNodeTaskDraft}
        setNodeTaskError={setNodeTaskError}
        setNodeContextDraft={setNodeContextDraft}
        setNodeContextError={setNodeContextError}
      />
    );
  }

  if (selectedNode.type === "llm_router") {
    return (
      <LlmRouterNodeForm
        config={config}
        patchNodeConfig={patchNodeConfig}
        hasNodeFieldIssue={hasNodeFieldIssue}
      />
    );
  }

  if (selectedNode.type === "agent_loop") {
    return (
      <AgentLoopNodeForm
        config={config}
        mcpServers={mcpServers}
        mcpCatalogByServer={mcpCatalogByServer}
        patchNodeConfig={patchNodeConfig}
        hasNodeFieldIssue={hasNodeFieldIssue}
      />
    );
  }

  if (selectedNode.type === "user_input") {
    return (
      <UserInputNodeForm
        config={config}
        patchNodeConfig={patchNodeConfig}
        hasNodeFieldIssue={hasNodeFieldIssue}
      />
    );
  }

  if (selectedNode.type === "wait_condition") {
    return (
      <WaitConditionNodeForm
        config={config}
        mcpServers={mcpServers}
        patchNodeConfig={patchNodeConfig}
        hasNodeFieldIssue={hasNodeFieldIssue}
      />
    );
  }

  return (
    <div className="workflow-builder-empty workflow-builder-field-full">
      This node type has no typed config fields yet. Use raw config JSON below if needed.
    </div>
  );
}
