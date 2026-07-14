import { useState } from "react";
import { useAppStore } from "@/store";
import { useDeleteMessage } from "@/hooks/useMessages";
import type { Message } from "@/types";

interface Props {
  message: Message;
}

export function MessageCard({ message }: Props) {
  const [copied, setCopied] = useState(false);
  const { openSlidePanel } = useAppStore();
  const { mutate: deleteMessage } = useDeleteMessage();
  const isUser = message.role === "user";
  const kind = String(message.kind || "message").trim() || "message";
  const isWorkflowWaiting = kind === "workflow_waiting";
  const isWorkflowBlocked = kind === "workflow_blocked";
  const isValidation = kind === "validation";
  const modelMetrics = message.metadataJson?.modelMetrics;

  const formatDuration = (durationMs?: number) => {
    if (!Number.isFinite(Number(durationMs))) return "";
    const value = Number(durationMs);
    return value < 1000 ? `${Math.round(value)} мс` : `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)} с`;
  };

  const background = isUser
    ? "var(--bg2, #1e2a38)"
    : isWorkflowBlocked
      ? "rgba(127, 29, 29, 0.35)"
      : isWorkflowWaiting
        ? "rgba(120, 53, 15, 0.28)"
        : isValidation
          ? "rgba(22, 101, 52, 0.22)"
          : "var(--bg, #141c26)";

  const label = isUser
    ? "Вы"
    : isWorkflowBlocked
      ? "Workflow blocked"
      : isWorkflowWaiting
        ? "Workflow waiting"
        : isValidation
          ? "Validation"
          : "Агент";

  const copy = () => {
    navigator.clipboard.writeText(message.contentText ?? "").then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div
      style={{
        marginBottom: 10,
        padding: "10px 14px",
        borderRadius: 8,
        background,
        border: "1px solid var(--border)",
        position: "relative",
      }}
      className="message-card"
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <span style={{ fontSize: 11, opacity: 0.65 }}>{label}</span>
        <div style={{ display: "flex", gap: 4, opacity: 0, transition: "opacity 0.15s" }} className="message-actions">
          <button
            onClick={copy}
            title="Копировать"
            style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", opacity: 0.6, fontSize: 12, padding: "2px 4px" }}
          >
            {copied ? "✓" : "⎘"}
          </button>
          <button
            onClick={() => openSlidePanel("message-detail", message as unknown as Record<string, unknown>)}
            title="Подробнее"
            style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", opacity: 0.6, fontSize: 12, padding: "2px 4px" }}
          >
            ↗
          </button>
          <button
            onClick={() => deleteMessage(message.id)}
            title="Удалить"
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--danger, #dc2626)", opacity: 0.6, fontSize: 12, padding: "2px 4px" }}
          >
            ✕
          </button>
        </div>
      </div>
      <div style={{ whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.6 }}>
        {message.contentText}
      </div>

      {!isUser && modelMetrics && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", marginTop: 9, paddingTop: 7, borderTop: "1px solid var(--border)", fontSize: 11, opacity: 0.58 }}>
          {modelMetrics.durationMs !== undefined && <span>Ответ: {formatDuration(modelMetrics.durationMs)}</span>}
          {modelMetrics.inputTokens !== undefined && <span>Вход: {modelMetrics.inputTokens} токенов</span>}
          {modelMetrics.outputTokens !== undefined && <span>Выход: {modelMetrics.outputTokens} токенов</span>}
          {modelMetrics.totalTokens !== undefined && <span>Всего: {modelMetrics.totalTokens} токенов</span>}
          {modelMetrics.model && <span>{modelMetrics.model}</span>}
        </div>
      )}

      <style>{`.message-card:hover .message-actions { opacity: 1 !important; }`}</style>
    </div>
  );
}
