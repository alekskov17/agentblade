import { useAppStore } from "@/store";
import { useTasks } from "@/hooks/useTasks";
import { usePauseTask, useResumeTask, useUpdateTaskStage } from "@/hooks/useTasks";
import type { Task } from "@/types";

function stageBadge(task: Task) {
  const color =
    task.status === "done" ? "#22c55e"
    : task.status === "failed" ? "#ef4444"
    : task.status === "blocked" ? "#f59e0b"
    : task.status === "paused" ? "#a78bfa"
    : "#3b82f6";
  return (
    <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4, background: color + "30", color, border: `1px solid ${color}50` }}>
      {task.stage}
    </span>
  );
}

export function TasksPanel() {
  const { selectedBranchId, openSlidePanel } = useAppStore();
  const { data: tasks = [] } = useTasks(selectedBranchId);
  const { mutate: pauseTask } = usePauseTask();
  const { mutate: resumeTask } = useResumeTask();
  const { mutate: updateStage } = useUpdateTaskStage();

  if (!tasks.length) {
    return <div className="hint">Нет задач для текущей ветки.</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {tasks.slice(0, 5).map((task) => (
        <div key={task.id} className="mini-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
            <div className="item-title" style={{ fontSize: 12 }}>{task.currentStep ?? task.stage}</div>
            {stageBadge(task)}
          </div>
          <div className="item-meta">step: {task.currentStep ?? "n/a"}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 8 }}>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
              onClick={() => openSlidePanel("task-state-detail", task as unknown as Record<string, unknown>)}>
              Open
            </button>
            {task.status !== "paused" && (
              <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
                onClick={() => pauseTask(task.id)}>
                Pause
              </button>
            )}
            {task.status === "paused" && (
              <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
                onClick={() => resumeTask(task.id)}>
                Resume
              </button>
            )}
            {task.stage !== "done" && (
              <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
                onClick={() => updateStage({ taskId: task.id, stage: "done" })}>
                Done
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
