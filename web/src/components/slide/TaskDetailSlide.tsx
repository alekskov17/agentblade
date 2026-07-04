import { useAppStore } from "@/store";
import type { Run } from "@/types";

interface Props {
  payload: Record<string, unknown>;
}

export function TaskDetailSlide({ payload }: Props) {
  const { closeSlidePanel } = useAppStore();
  const run = payload as unknown as Run & {
    runMode?: string;
    model?: string;
    startedAt?: string;
    completedAt?: string;
    errorText?: string;
    taskAuditSource?: string;
    taskStateAuditText?: string;
    taskStepAuditText?: string;
    workerPhase?: string;
    task?: Record<string, string>;
  };

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="mini-card">
        <div className="item-title">Run State</div>
        <div className="kv-grid" style={{ marginTop: 8 }}>
          <div className="kv-row"><div className="kv-label">Status</div><div className="kv-value">{run.status}</div></div>
          <div className="kv-row"><div className="kv-label">Worker Phase</div><div className="kv-value">{run.workerPhase ?? "n/a"}</div></div>
          <div className="kv-row"><div className="kv-label">Model</div><div className="kv-value">{run.model ?? "n/a"}</div></div>
          <div className="kv-row"><div className="kv-label">Created</div><div className="kv-value">{run.createdAt}</div></div>
        </div>
      </div>

      <div className="mini-card">
        <div className="item-title">Execution</div>
        <div className="kv-grid" style={{ marginTop: 8 }}>
          <div className="kv-row"><div className="kv-label">Started</div><div className="kv-value">{run.startedAt ?? "n/a"}</div></div>
          <div className="kv-row"><div className="kv-label">Completed</div><div className="kv-value">{run.completedAt ?? "n/a"}</div></div>
          <div className="kv-row"><div className="kv-label">Branch</div><div className="kv-value">{run.branchId ?? "n/a"}</div></div>
        </div>
      </div>

      {run.task && (
        <div className="mini-card">
          <div className="item-title">Task State Machine</div>
          <div className="kv-grid" style={{ marginTop: 8 }}>
            <div className="kv-row"><div className="kv-label">Stage</div><div className="kv-value">{run.task.stage ?? "n/a"}</div></div>
            <div className="kv-row"><div className="kv-label">Current step</div><div className="kv-value">{run.task.currentStep ?? "n/a"}</div></div>
          </div>
        </div>
      )}

      {run.errorText && (
        <div className="mini-card">
          <div className="item-title">Error</div>
          <div className="preview-box" style={{ marginTop: 8 }}>{run.errorText}</div>
        </div>
      )}

      {(run.taskStateAuditText || run.taskStepAuditText) && (
        <div className="mini-card">
          <div className="item-title">Audit Trail</div>
          {run.taskStateAuditText && (
            <>
              <div className="section-title" style={{ marginTop: 8 }}>TASK_STATE</div>
              <div className="preview-box">{run.taskStateAuditText}</div>
            </>
          )}
          {run.taskStepAuditText && (
            <>
              <div className="section-title" style={{ marginTop: 8 }}>TASK_STEP_UPDATE</div>
              <div className="preview-box">{run.taskStepAuditText}</div>
            </>
          )}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn secondary" onClick={closeSlidePanel}>Close</button>
      </div>
    </div>
  );
}
