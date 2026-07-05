import { usePromptLog } from "@/hooks/usePromptLogs";

const STEP_COLORS: Record<string, string> = {
  main_agent: "#6366f1",
  mcp_planner: "#f59e0b",
  agent_loop_reasoning: "#10b981",
  validation: "#ef4444",
  workflow_subagent: "#8b5cf6",
  workflow_agent_loop: "#3b82f6",
  rag_search: "#0ea5e9",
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

type RagSearchMeta = {
  postProcessingEnabled?: boolean;
  similarityThresholdEnabled?: boolean;
  heuristicEnabled?: boolean;
  rerankerEnabled?: boolean;
  rerankerApplied?: boolean;
  rerankerProvider?: string;
  rerankerModel?: string;
  rerankerFallbackReason?: string;
  topKBefore?: number;
  topKAfter?: number;
  similarityThreshold?: number;
  rerankerTopN?: number;
  rerankerMinScore?: number;
  fetchedCount?: number;
  thresholdPassedCount?: number;
  thresholdFilteredCount?: number;
  heuristicFilteredCount?: number;
  rerankerInputCount?: number;
  rerankerFilteredCount?: number;
  dedupedCount?: number;
  finalCount?: number;
};

type RagSearchItem = {
  id?: string;
  path?: string;
  startLine?: number;
  endLine?: number;
  distance?: number;
  heuristicScore?: number;
  rerankerScore?: number;
  rerankerReason?: string;
};

function parseRagResponse(response: string | null): { meta?: RagSearchMeta; selectedItems?: RagSearchItem[] } | null {
  if (!response) return null;
  try {
    const parsed = JSON.parse(response) as { meta?: RagSearchMeta; selectedItems?: RagSearchItem[] };
    return parsed;
  } catch {
    return null;
  }
}

function fmtNumber(value: number | undefined, fractionDigits = 2) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toFixed(fractionDigits);
}

export function PromptLogDetailSlide({ payload }: { payload: Record<string, unknown> }) {
  const logId = payload.logId as string | undefined;
  const { data: log, isLoading } = usePromptLog(logId ?? null);

  if (isLoading) return <div style={{ padding: 20 }} className="hint">Загрузка…</div>;
  if (!log) return <div style={{ padding: 20 }} className="hint">Лог не найден.</div>;

  const ragData = log.step === "rag_search" ? parseRagResponse(log.response) : null;
  const ragMeta = ragData?.meta;
  const ragItems = ragData?.selectedItems ?? [];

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

      {log.step === "rag_search" && ragMeta && (
        <div className="mini-card">
          <div className="item-title" style={{ marginBottom: 8 }}>RAG Retrieval</div>
          <div className="kv-grid">
            <div className="kv-row"><div className="kv-label">Post-processing</div><div className="kv-value">{ragMeta.postProcessingEnabled === false ? "off" : "on"}</div></div>
            <div className="kv-row"><div className="kv-label">Threshold stage</div><div className="kv-value">{ragMeta.similarityThresholdEnabled === false ? "off" : "on"}</div></div>
            <div className="kv-row"><div className="kv-label">Heuristic stage</div><div className="kv-value">{ragMeta.heuristicEnabled === false ? "off" : "on"}</div></div>
            <div className="kv-row"><div className="kv-label">Reranker stage</div><div className="kv-value">{ragMeta.rerankerEnabled === true ? "on" : "off"}</div></div>
            <div className="kv-row"><div className="kv-label">Reranker applied</div><div className="kv-value">{ragMeta.rerankerApplied === true ? "yes" : "no"}</div></div>
            <div className="kv-row"><div className="kv-label">Reranker provider</div><div className="kv-value">{ragMeta.rerankerProvider ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Reranker model</div><div className="kv-value">{ragMeta.rerankerModel ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Top-K Before</div><div className="kv-value">{ragMeta.topKBefore ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Top-K After</div><div className="kv-value">{ragMeta.topKAfter ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Threshold</div><div className="kv-value">{fmtNumber(ragMeta.similarityThreshold)}</div></div>
            <div className="kv-row"><div className="kv-label">Reranker Top-N</div><div className="kv-value">{ragMeta.rerankerTopN ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Reranker Min Score</div><div className="kv-value">{fmtNumber(ragMeta.rerankerMinScore)}</div></div>
            <div className="kv-row"><div className="kv-label">Fetched</div><div className="kv-value">{ragMeta.fetchedCount ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">After threshold</div><div className="kv-value">{ragMeta.thresholdPassedCount ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Threshold filtered</div><div className="kv-value">{ragMeta.thresholdFilteredCount ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Heuristic filtered</div><div className="kv-value">{ragMeta.heuristicFilteredCount ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Reranker input</div><div className="kv-value">{ragMeta.rerankerInputCount ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Reranker filtered</div><div className="kv-value">{ragMeta.rerankerFilteredCount ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Deduped</div><div className="kv-value">{ragMeta.dedupedCount ?? "—"}</div></div>
            <div className="kv-row"><div className="kv-label">Final</div><div className="kv-value">{ragMeta.finalCount ?? "—"}</div></div>
          </div>

          {ragMeta.rerankerFallbackReason && (
            <div className="hint" style={{ marginTop: 10 }}>
              Reranker fallback: {ragMeta.rerankerFallbackReason}
            </div>
          )}

          {ragItems.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div className="section-title" style={{ marginBottom: 8 }}>Selected Chunks</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {ragItems.map((item, index) => (
                  <div
                    key={item.id ?? `${item.path}-${index}`}
                    style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 10, background: "var(--surface)" }}
                  >
                    <div style={{ fontFamily: "monospace", fontSize: 12, wordBreak: "break-word" }}>
                      {item.path ?? "—"}
                    </div>
                    <div className="hint" style={{ marginTop: 4, fontSize: 11 }}>
                      lines {item.startLine ?? "—"}-{item.endLine ?? "—"} · distance {fmtNumber(item.distance, 4)}
                      {" · "}heuristic {fmtNumber(item.heuristicScore, 2)}
                      {" · "}reranker {fmtNumber(item.rerankerScore, 2)}
                    </div>
                    {item.rerankerReason && (
                      <div className="hint" style={{ marginTop: 4, fontSize: 11 }}>
                        {item.rerankerReason}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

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
