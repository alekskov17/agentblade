import { usePromptLog } from "@/hooks/usePromptLogs";

const STEP_COLORS: Record<string, string> = {
  main_agent: "#6366f1",
  mcp_planner: "#f59e0b",
  agent_loop_reasoning: "#10b981",
  validation: "#ef4444",
  workflow_subagent: "#8b5cf6",
  workflow_agent_loop: "#3b82f6",
};

function stepColor(step: string) {
  for (const [k, v] of Object.entries(STEP_COLORS)) {
    if (step.startsWith(k)) return v;
  }
  return "#6b7280";
}

function renderMessage(msg: unknown, i: number) {
  const m = msg as Record<string, unknown>;
  const role = String(m.role ?? "");
  const content = m.content;
  let text = "";
  if (typeof content === "string") {
    text = content;
  } else if (Array.isArray(content)) {
    text = content.map((c: unknown) => {
      const part = c as Record<string, unknown>;
      return String(part.text ?? part.input_text ?? "");
    }).join("\n");
  }
  const isUser = role === "user";
  return (
    <div key={i} style={{
      marginBottom: 10,
      borderLeft: `3px solid ${isUser ? "var(--accent)" : "var(--border)"}`,
      paddingLeft: 10,
    }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: isUser ? "var(--accent)" : "var(--text-muted)", marginBottom: 3, textTransform: "uppercase", letterSpacing: "0.06em" }}>
        {role}
      </div>
      <pre style={{ margin: 0, fontFamily: "monospace", fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--text)" }}>
        {text}
      </pre>
    </div>
  );
}

export function PromptLogDetailSlide({ payload }: { payload: Record<string, unknown> }) {
  const logId = payload.logId as string | undefined;
  const { data: log, isLoading } = usePromptLog(logId ?? null);

  if (isLoading) return <div style={{ padding: 20 }} className="hint">Загрузка…</div>;
  if (!log) return <div style={{ padding: 20 }} className="hint">Лог не найден.</div>;

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 16, height: "100%", overflowY: "auto" }}>
      {/* Meta */}
      <div className="mini-card">
        <div className="kv-grid">
          <div className="kv-row"><div className="kv-label">Step</div>
            <div className="kv-value">
              <span style={{ background: stepColor(log.step), color: "#fff", borderRadius: 4, padding: "1px 8px", fontSize: 11, fontWeight: 700 }}>{log.step}</span>
            </div>
          </div>
          <div className="kv-row"><div className="kv-label">Model</div><div className="kv-value">{log.model}</div></div>
          <div className="kv-row"><div className="kv-label">Time</div><div className="kv-value">{new Date(log.createdAt).toLocaleString()}</div></div>
          {log.durationMs != null && <div className="kv-row"><div className="kv-label">Duration</div><div className="kv-value">{log.durationMs}ms</div></div>}
          {log.inputTokens != null && <div className="kv-row"><div className="kv-label">Input tokens</div><div className="kv-value">{log.inputTokens}</div></div>}
          {log.outputTokens != null && <div className="kv-row"><div className="kv-label">Output tokens</div><div className="kv-value">{log.outputTokens}</div></div>}
          {log.runId && <div className="kv-row"><div className="kv-label">Run ID</div><div className="kv-value" style={{ fontFamily: "monospace", fontSize: 11 }}>{log.runId}</div></div>}
        </div>
      </div>

      {/* System Prompt */}
      {log.systemPrompt && (
        <div className="mini-card">
          <div className="item-title" style={{ marginBottom: 8 }}>System Prompt</div>
          <pre style={{ margin: 0, fontFamily: "monospace", fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--text)", maxHeight: 300, overflowY: "auto" }}>
            {log.systemPrompt}
          </pre>
        </div>
      )}

      {/* Messages */}
      {Array.isArray(log.messagesJson) && log.messagesJson.length > 0 && (
        <div className="mini-card">
          <div className="item-title" style={{ marginBottom: 8 }}>Messages ({log.messagesJson.length})</div>
          <div style={{ maxHeight: 400, overflowY: "auto" }}>
            {log.messagesJson.map(renderMessage)}
          </div>
        </div>
      )}

      {/* Response */}
      {log.response && (
        <div className="mini-card">
          <div className="item-title" style={{ marginBottom: 8 }}>Response</div>
          <pre style={{ margin: 0, fontFamily: "monospace", fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--text)", maxHeight: 400, overflowY: "auto" }}>
            {log.response}
          </pre>
        </div>
      )}
    </div>
  );
}
