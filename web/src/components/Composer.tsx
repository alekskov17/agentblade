import { useState, useRef, useCallback } from "react";
import { useSendMessage } from "@/hooks/useMessages";
import { useAppStore } from "@/store";
import { RunStatus } from "@/components/RunStatus";
import type { ComposerMode, Task } from "@/types";

interface Props {
  activeRun: boolean;
  composerMode: ComposerMode;
  composerStatusText: string;
  currentTask: Task | null;
  activeRunId?: string | null;
}

export function Composer({
  activeRun,
  composerMode,
  composerStatusText,
  currentTask,
  activeRunId,
}: Props) {
  const [text, setText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { mutate: sendMessage, isPending } = useSendMessage();
  const { selectedBranchId } = useAppStore();

  const isDisabled = isPending || composerMode !== "idle" || !selectedBranchId;

  const submit = useCallback(() => {
    const value = text.trim();
    if (!value || isDisabled) return;
    setText("");
    sendMessage(value);
  }, [text, isDisabled, sendMessage]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div
      style={{
        borderTop: "1px solid var(--border)",
        padding: "10px 16px 14px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <RunStatus
        activeRun={activeRun}
        composerMode={composerMode}
        composerStatusText={composerStatusText}
        currentTask={currentTask}
        activeRunId={activeRunId}
      />

      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={isDisabled}
          placeholder={
            !selectedBranchId
              ? "Выбери ветку для разговора"
              : composerMode !== "idle"
              ? "Агент обрабатывает…"
              : "Сообщение… (Enter — отправить, Shift+Enter — новая строка)"
          }
          rows={3}
          style={{
            flex: 1,
            resize: "none",
            padding: "8px 10px",
            borderRadius: 8,
            border: "1px solid var(--border)",
            background: "var(--bg2, #1e2a38)",
            color: "inherit",
            fontSize: 14,
            fontFamily: "inherit",
            outline: "none",
            opacity: isDisabled ? 0.5 : 1,
          }}
        />
        <button
          onClick={submit}
          disabled={isDisabled || !text.trim()}
          style={{
            padding: "8px 16px",
            borderRadius: 8,
            border: "none",
            background: isDisabled || !text.trim() ? "var(--border)" : "var(--accent, #2563eb)",
            color: "#fff",
            cursor: isDisabled || !text.trim() ? "not-allowed" : "pointer",
            fontSize: 13,
            fontWeight: 600,
            flexShrink: 0,
            height: 36,
          }}
        >
          {composerMode !== "idle" ? "…" : "Отправить"}
        </button>
      </div>
    </div>
  );
}
