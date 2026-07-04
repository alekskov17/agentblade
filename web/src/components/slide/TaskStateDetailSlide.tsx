import { useAppStore } from "@/store";
import { usePauseTask, useResumeTask, useUpdateTaskStage } from "@/hooks/useTasks";
import type { Task } from "@/types";

interface Props {
  payload: Record<string, unknown>;
}

export function TaskStateDetailSlide({ payload }: Props) {
  const { closeSlidePanel } = useAppStore();
  const task = payload as unknown as Task & { goal?: string; resultSummary?: string; pauseRequested?: boolean };

  const { mutate: pauseTask } = usePauseTask();
  const { mutate: resumeTask } = useResumeTask();
  const { mutate: updateStage } = useUpdateTaskStage();

  const needsPlanConfirmation = task.stage === "planning" && task.status === "active";
  const canMarkDone = task.stage !== "done";
  const canMarkBlocked = task.stage !== "blocked" && task.stage !== "done";
  const canReturnToExecution = task.stage === "blocked" || task.stage === "validation";

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="mini-card">
        <div className="item-title">Task Overview</div>
        <div className="kv-grid" style={{ marginTop: 8 }}>
          <div className="kv-row"><div className="kv-label">Stage</div><div className="kv-value">{task.stage}</div></div>
          <div className="kv-row"><div className="kv-label">Status</div><div className="kv-value">{task.status}</div></div>
          <div className="kv-row"><div className="kv-label">Current step</div><div className="kv-value">{task.currentStep ?? "n/a"}</div></div>
          <div className="kv-row"><div className="kv-label">Expected</div><div className="kv-value">{task.expectedAction ?? "n/a"}</div></div>
          {task.pauseRequested != null && (
            <div className="kv-row"><div className="kv-label">Pause requested</div><div className="kv-value">{task.pauseRequested ? "yes" : "no"}</div></div>
          )}
        </div>
      </div>

      {task.goal && (
        <div className="mini-card">
          <div className="item-title">Goal</div>
          <div className="hint" style={{ marginTop: 8 }}>{task.goal}</div>
        </div>
      )}

      {task.resultSummary && (
        <div className="mini-card">
          <div className="item-title">Result Summary</div>
          <div className="preview-box" style={{ marginTop: 8 }}>{task.resultSummary}</div>
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}>
        <button className="btn secondary" onClick={closeSlidePanel}>Close</button>
        {needsPlanConfirmation && (
          <button className="btn" onClick={() => { updateStage({ taskId: task.id, stage: "execution" }); closeSlidePanel(); }}>
            Confirm Plan
          </button>
        )}
        {canReturnToExecution && (
          <button className="btn secondary" onClick={() => updateStage({ taskId: task.id, stage: "execution" })}>
            Back To Execution
          </button>
        )}
        {canMarkBlocked && (
          <button className="btn secondary" onClick={() => updateStage({ taskId: task.id, stage: "blocked" })}>
            Blocked
          </button>
        )}
        {task.status !== "paused" && (
          <button className="btn secondary" onClick={() => pauseTask(task.id)}>Pause</button>
        )}
        {task.status === "paused" && (
          <button className="btn secondary" onClick={() => resumeTask(task.id)}>Resume</button>
        )}
        {canMarkDone && (
          <button className="btn" onClick={() => { updateStage({ taskId: task.id, stage: "done" }); closeSlidePanel(); }}>
            Done
          </button>
        )}
      </div>
    </div>
  );
}
