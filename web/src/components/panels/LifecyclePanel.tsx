import { useState } from "react";
import { useAppStore } from "@/store";
import { useProjects } from "@/hooks/useProjects";
import { useRuns } from "@/hooks/useRuns";
import { useTasks } from "@/hooks/useTasks";
import {
  useTaskWorkflows,
  useTaskWorkflowExecutions,
  useCreateTaskWorkflow,
  usePublishTaskWorkflow,
  useAssignTaskWorkflow,
  useDeleteTaskWorkflow,
} from "@/hooks/useTaskWorkflows";
import { useResumeTask } from "@/hooks/useTasks";
import { ConfirmModal } from "@/components/ConfirmModal";
import type { TaskWorkflowDefinition, TaskWorkflowExecution } from "@/types";

function getExecutionDisplayState(execution: TaskWorkflowExecution | null) {
  if (!execution) {
    return {
      status: "idle",
      label: "idle",
      waitingReason: "",
      isWaitingForUser: false,
    };
  }

  const waitingReason = String(
    execution.waitingReason
    || execution.resultJson?.waitingFor
    || execution.stateJson?.waitingReason
    || ""
  ).trim();
  const isWaitingForUser = execution.status === "waiting"
    || waitingReason.length > 0;

  return {
    status: isWaitingForUser ? "waiting" : execution.status,
    label: isWaitingForUser ? "awaiting approval" : execution.status,
    waitingReason,
    isWaitingForUser,
  };
}

function statusBadge(status: string) {
  const color =
    status === "published" ? "#22c55e"
    : status === "draft" ? "#f59e0b"
    : status === "waiting" ? "#a78bfa"
    : status === "running" ? "#3b82f6"
    : status === "done" ? "#22c55e"
    : status === "failed" ? "#ef4444"
    : "#6b7280";
  return (
    <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4, background: color + "25", color, border: `1px solid ${color}40` }}>
      {status}
    </span>
  );
}

function ExecutionSummary({ execution }: { execution: TaskWorkflowExecution }) {
  const display = getExecutionDisplayState(execution);
  return (
    <div style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid var(--border)", fontSize: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div>
        <span style={{ opacity: 0.5 }}>{execution.id.slice(0, 8)}</span>
        {execution.currentNodeKey && <span style={{ marginLeft: 8, opacity: 0.7 }}>→ {execution.currentNodeKey}</span>}
      </div>
      {statusBadge(display.status)}
    </div>
  );
}

interface WorkflowCardProps {
  definition: TaskWorkflowDefinition;
  isActive: boolean;
  projectId: string | null;
  onOpen: () => void;
  onAssign: () => void;
  onPublish: () => void;
  onDelete: () => void;
}

function WorkflowCard({ definition, isActive, projectId, onOpen, onAssign, onPublish, onDelete }: WorkflowCardProps) {
  const activeVersionStatus = definition.activeVersion?.status;
  const isDraft = activeVersionStatus === "draft" || (!activeVersionStatus && !definition.isPublished);
  const builderUrl = `/workflow-builder?workflowId=${definition.id}${projectId ? `&projectId=${projectId}` : ""}`;
  return (
    <div className="mini-card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div>
          <div className="item-title">{definition.name || "Unnamed workflow"}</div>
          <div className="item-meta">{definition.description ?? definition.slug ?? "—"}</div>
        </div>
        {statusBadge(isDraft ? "draft" : "published")}
      </div>
      <div className="kv-grid" style={{ marginTop: 8 }}>
        <div className="kv-row"><div className="kv-label">Slug</div><div className="kv-value">{definition.slug}</div></div>
        <div className="kv-row"><div className="kv-label">Version</div><div className="kv-value">{definition.currentVersionNo ?? 1}</div></div>
        <div className="kv-row"><div className="kv-label">Active</div><div className="kv-value">{isActive ? "yes" : "no"}</div></div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 10 }}>
        <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }} onClick={onOpen}>Open</button>
        <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
          onClick={() => window.open(builderUrl, "_blank")}>Full Editor ↗</button>
        <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }} onClick={onAssign}>Assign</button>
        {isDraft && <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }} onClick={onPublish}>Publish</button>}
        {!isActive && <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px", color: "var(--danger,#dc2626)" }} onClick={onDelete}>Delete</button>}
      </div>
    </div>
  );
}

export function LifecyclePanel() {
  const { selectedProjectId, selectedBranchId, openSlidePanel } = useAppStore();
  const { data: projects = [] } = useProjects();
  const { data: runs = [] } = useRuns(selectedBranchId);
  const { data: tasks = [] } = useTasks(selectedBranchId);
  const { data: workflows = [], isLoading } = useTaskWorkflows(selectedProjectId);
  const project = projects.find((p) => p.id === selectedProjectId);
  const activeWorkflowId = project?.activeTaskWorkflowDefinition?.id ?? null;
  const { data: executions = [] } = useTaskWorkflowExecutions(activeWorkflowId);

  const { mutate: createWorkflow, isPending: creating } = useCreateTaskWorkflow(selectedProjectId);
  const { mutate: publishWorkflow } = usePublishTaskWorkflow(selectedProjectId);
  const { mutate: assignWorkflow } = useAssignTaskWorkflow(selectedProjectId);
  const { mutate: deleteWorkflow } = useDeleteTaskWorkflow(selectedProjectId);
  const { mutate: resumeTask } = useResumeTask();

  const [deleteTarget, setDeleteTarget] = useState<TaskWorkflowDefinition | null>(null);

  const currentTask = tasks[0] ?? null;
  const activeExecution = executions.find((item) => item.status === "waiting")
    ?? executions.find((item) => item.status === "running")
    ?? executions[0]
    ?? null;
  const executionDisplay = getExecutionDisplayState(activeExecution);
  const waitingForUser = executionDisplay.isWaitingForUser;
  const sorted = [...workflows].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  if (isLoading) return <div className="hint">Загрузка…</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {/* Summary */}
      <div className="mini-card">
        <div className="item-title">Task Lifecycle Runtime</div>
        <div className="kv-grid" style={{ marginTop: 8 }}>
          <div className="kv-row"><div className="kv-label">Definitions</div><div className="kv-value">{workflows.length}</div></div>
          <div className="kv-row"><div className="kv-label">Active Workflow</div><div className="kv-value">{project?.activeTaskWorkflowDefinition?.name ?? "none"}</div></div>
          <div className="kv-row"><div className="kv-label">Current run</div><div className="kv-value">{runs[0]?.status ?? "idle"}</div></div>
        </div>
        <button className="btn" style={{ marginTop: 10 }} onClick={() => createWorkflow()} disabled={creating}>
          {creating ? "Создаём…" : "+ New Workflow"}
        </button>
      </div>

      {/* Active workflow snapshot */}
      {project?.activeTaskWorkflowDefinition && (
        <div className="mini-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <div className="item-title">Active Runtime Snapshot</div>
              <div className="item-meta">{project.activeTaskWorkflowDefinition.name}</div>
            </div>
            {activeExecution && statusBadge(executionDisplay.status)}
          </div>
          <div className="kv-grid" style={{ marginTop: 8 }}>
            <div className="kv-row"><div className="kv-label">Current Node</div><div className="kv-value">{activeExecution?.currentNodeKey ?? "n/a"}</div></div>
            <div className="kv-row"><div className="kv-label">Task Stage</div><div className="kv-value">{currentTask?.stage ?? "n/a"}</div></div>
            <div className="kv-row"><div className="kv-label">Expected</div><div className="kv-value">{currentTask?.expectedAction ?? executionDisplay.label}</div></div>
          </div>

          {waitingForUser && (
            <div style={{ marginTop: 10 }}>
              <div className="hint" style={{ marginBottom: 6 }}>
                Workflow ждёт подтверждение пользователя.
                {executionDisplay.waitingReason ? ` ${executionDisplay.waitingReason}` : ""}
              </div>
              <div className="hint">
                Ответ и подтверждение должны приходить через общий чат задачи, а не из snapshot-панели.
              </div>
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
              onClick={() => openSlidePanel("task-workflow-editor", { workflowId: activeWorkflowId } as Record<string, unknown>)}>
              Open
            </button>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
              onClick={() => window.open(`/workflow-builder?workflowId=${activeWorkflowId}${selectedProjectId ? `&projectId=${selectedProjectId}` : ""}`, "_blank")}>
              Full Editor ↗
            </button>
            {currentTask && (
              <>
                <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
                  onClick={() => openSlidePanel("task-state-detail", currentTask as unknown as Record<string, unknown>)}>
                  Open Task
                </button>
                {currentTask.status !== "done" && currentTask.status !== "failed" && (
                  <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
                    onClick={() => resumeTask(currentTask.id)}>
                    Resume
                  </button>
                )}
              </>
            )}
          </div>

          {/* Recent executions */}
          {executions.length > 0 && (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 4 }}>
              {executions.slice(0, 3).map((ex) => <ExecutionSummary key={ex.id} execution={ex} />)}
            </div>
          )}
        </div>
      )}

      {/* Workflow list */}
      {sorted.length === 0 && (
        <div className="mini-card">
          <div className="item-title">No lifecycle workflows yet</div>
          <div className="hint" style={{ marginTop: 4 }}>Создай первый workflow и назначь его проекту.</div>
        </div>
      )}

      {sorted.map((def) => (
        <WorkflowCard
          key={def.id}
          definition={def}
          isActive={def.id === activeWorkflowId}
          projectId={selectedProjectId}
          onOpen={() => openSlidePanel("task-workflow-editor", { workflowId: def.id } as Record<string, unknown>)}
          onAssign={() => assignWorkflow(def.id)}
          onPublish={() => publishWorkflow(def.id)}
          onDelete={() => setDeleteTarget(def)}
        />
      ))}

      {deleteTarget && (
        <ConfirmModal
          title="Delete Workflow"
          message={`Delete workflow "${deleteTarget.name}"? This cannot be undone.`}
          confirmLabel="Delete"
          onConfirm={async () => { deleteWorkflow(deleteTarget.id); setDeleteTarget(null); }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
