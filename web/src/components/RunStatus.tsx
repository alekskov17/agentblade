import { useEffect, useRef, useState } from "react";
import type { Task } from "@/types";
import type { ComposerMode } from "@/types";
import { useRunActivity } from "@/hooks/useRunActivity";

interface Props {
  activeRun: boolean;
  composerMode: ComposerMode;
  composerStatusText: string;
  currentTask: Task | null;
  activeRunId?: string | null;
}

export function RunStatus({ activeRun, composerMode, composerStatusText, currentTask, activeRunId }: Props) {
  const { data: activity } = useRunActivity(activeRunId ?? null, activeRun);

  // Keep last non-null activity message so it doesn't flicker away between polls
  const lastMsg = useRef<string | null>(null);
  const [displayMsg, setDisplayMsg] = useState<string | null>(null);

  useEffect(() => {
    if (activity?.message) {
      lastMsg.current = activity.message;
      setDisplayMsg(activity.message);
    }
  }, [activity?.message]);

  useEffect(() => {
    if (!activeRun) {
      lastMsg.current = null;
      setDisplayMsg(null);
    }
  }, [activeRun]);

  if (!activeRun && composerMode === "idle") return null;

  const activityText = displayMsg || composerStatusText || "Агент работает…";

  return (
    <div
      style={{
        marginTop: 12,
        padding: "8px 12px",
        display: "flex",
        alignItems: "center",
        gap: 10,
        background: "var(--bg2, #1e2a38)",
        borderRadius: 8,
        border: "1px solid var(--border)",
        fontSize: 13,
        minHeight: 36,
      }}
    >
      {activeRun && (
        <span
          style={{
            display: "inline-block",
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: "var(--accent, #2563eb)",
            flexShrink: 0,
            animation: "pulse 1.4s ease-in-out infinite",
          }}
        />
      )}
      <span
        style={{
          flex: 1,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          opacity: 0.85,
        }}
      >
        {activeRun
          ? activityText
          : composerMode === "queued"
          ? `⏳ ${composerStatusText || "В очереди..."}`
          : composerStatusText}
      </span>
      {currentTask && (
        <span style={{ opacity: 0.5, fontSize: 11, flexShrink: 0 }}>
          {currentTask.stage}
        </span>
      )}
    </div>
  );
}
