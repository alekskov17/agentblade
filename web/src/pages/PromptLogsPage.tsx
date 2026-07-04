import { useState } from "react";
import { useProjects } from "@/hooks/useProjects";
import { usePromptLogs, type PromptLogSummary } from "@/hooks/usePromptLogs";
import { PromptLogDetailSlide } from "@/components/slide/PromptLogDetailSlide";

const STEPS = ["", "llm_router", "agents_sdk_execution", "main_agent", "mcp_planner", "agent_loop_reasoning", "agent_loop_execute", "workflow_agent_loop", "workflow_subagent", "validation", "rag_search"];

const STEP_COLORS: Record<string, string> = {
  main_agent: "#6366f1",
  llm_router: "#2563eb",
  agents_sdk_execution: "#0f766e",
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

function fmt(ms: number | null) {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function PromptLogsPage() {
  const params = new URLSearchParams(window.location.search);
  const { data: projects = [] } = useProjects();

  const [projectId, setProjectId] = useState(params.get("projectId") ?? projects[0]?.id ?? "");
  const [step, setStep] = useState("");
  const [runId, setRunId] = useState("");
  const [offset, setOffset] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const limit = 50;
  const { data, isLoading } = usePromptLogs(projectId || null, { step: step || undefined, runId: runId || undefined, limit, offset });

  const items: PromptLogSummary[] = data?.items ?? [];
  const total = data?.total ?? 0;

  const panelWidth = Math.min(window.innerWidth * 0.8, 1100);

  return (
    <div style={{ display: "flex", height: "100vh", overflow: "hidden", background: "var(--bg)" }}>
      {/* Main table panel */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Header */}
        <div style={{ padding: "12px 20px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
          <a href="/" style={{ color: "var(--text-muted)", fontSize: 13, textDecoration: "none" }}>← Назад</a>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Prompt Logs</h2>
          {total > 0 && <span className="hint" style={{ marginLeft: "auto" }}>{total} записей</span>}
        </div>

        {/* Filters */}
        <div style={{ padding: "10px 20px", borderBottom: "1px solid var(--border)", display: "flex", gap: 10, flexWrap: "wrap", flexShrink: 0 }}>
          <select className="field" style={{ minWidth: 160 }} value={projectId} onChange={(e) => { setProjectId(e.target.value); setOffset(0); }}>
            <option value="">— проект —</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="field" style={{ minWidth: 180 }} value={step} onChange={(e) => { setStep(e.target.value); setOffset(0); }}>
            {STEPS.map((s) => <option key={s} value={s}>{s || "— все шаги —"}</option>)}
          </select>
          <input className="field" style={{ minWidth: 240 }} placeholder="Run ID…" value={runId} onChange={(e) => { setRunId(e.target.value); setOffset(0); }} />
          {runId && <button className="btn secondary" style={{ padding: "4px 10px" }} onClick={() => setRunId("")}>×</button>}
        </div>

        {/* Table */}
        <div style={{ flex: 1, overflowY: "auto" }}>
          {isLoading && <div className="hint" style={{ padding: 20 }}>Загрузка…</div>}
          {!isLoading && items.length === 0 && (
            <div className="hint" style={{ padding: 20 }}>Логов нет. Отправь сообщение агенту и они появятся здесь.</div>
          )}
          {items.length > 0 && (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ background: "var(--surface)", borderBottom: "1px solid var(--border)" }}>
                  <th style={{ padding: "8px 16px", textAlign: "left", fontWeight: 600, color: "var(--text-muted)", width: 180 }}>Время</th>
                  <th style={{ padding: "8px 12px", textAlign: "left", fontWeight: 600, color: "var(--text-muted)", width: 190 }}>Шаг</th>
                  <th style={{ padding: "8px 12px", textAlign: "left", fontWeight: 600, color: "var(--text-muted)" }}>Модель</th>
                  <th style={{ padding: "8px 12px", textAlign: "right", fontWeight: 600, color: "var(--text-muted)", width: 80 }}>Вход</th>
                  <th style={{ padding: "8px 12px", textAlign: "right", fontWeight: 600, color: "var(--text-muted)", width: 80 }}>Выход</th>
                  <th style={{ padding: "8px 12px", textAlign: "right", fontWeight: 600, color: "var(--text-muted)", width: 80 }}>Время</th>
                  <th style={{ padding: "8px 12px", textAlign: "left", fontWeight: 600, color: "var(--text-muted)" }}>Run ID</th>
                </tr>
              </thead>
              <tbody>
                {items.map((log) => (
                  <tr
                    key={log.id}
                    onClick={() => setSelectedId(log.id === selectedId ? null : log.id)}
                    style={{
                      borderBottom: "1px solid var(--border)",
                      cursor: "pointer",
                      background: log.id === selectedId ? "color-mix(in srgb, var(--accent) 8%, transparent)" : "transparent",
                      transition: "background 0.1s",
                    }}
                    onMouseEnter={(e) => { if (log.id !== selectedId) (e.currentTarget as HTMLTableRowElement).style.background = "var(--surface)"; }}
                    onMouseLeave={(e) => { if (log.id !== selectedId) (e.currentTarget as HTMLTableRowElement).style.background = "transparent"; }}
                  >
                    <td style={{ padding: "8px 16px", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {new Date(log.createdAt).toLocaleTimeString()}&nbsp;
                      <span style={{ fontSize: 11 }}>{new Date(log.createdAt).toLocaleDateString()}</span>
                    </td>
                    <td style={{ padding: "8px 12px" }}>
                      <span style={{
                        background: stepColor(log.step), color: "#fff",
                        borderRadius: 4, padding: "2px 7px", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap",
                      }}>{log.step}</span>
                    </td>
                    <td style={{ padding: "8px 12px", fontFamily: "monospace", fontSize: 12 }}>{log.model}</td>
                    <td style={{ padding: "8px 12px", textAlign: "right", color: "var(--text-muted)" }}>{log.inputTokens ?? "—"}</td>
                    <td style={{ padding: "8px 12px", textAlign: "right", color: "var(--text-muted)" }}>{log.outputTokens ?? "—"}</td>
                    <td style={{ padding: "8px 12px", textAlign: "right", color: "var(--text-muted)" }}>{fmt(log.durationMs)}</td>
                    <td style={{ padding: "8px 12px", fontFamily: "monospace", fontSize: 11, color: "var(--text-muted)", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {log.runId ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* Pagination */}
          {total > limit && (
            <div style={{ padding: "12px 20px", display: "flex", gap: 8, justifyContent: "center" }}>
              <button className="btn secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>← Назад</button>
              <span className="hint" style={{ alignSelf: "center" }}>{offset + 1}–{Math.min(offset + limit, total)} из {total}</span>
              <button className="btn secondary" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>Вперёд →</button>
            </div>
          )}
        </div>
      </div>

      {/* Detail slide panel — 80% width */}
      {selectedId && (
        <div style={{
          width: panelWidth,
          flexShrink: 0,
          borderLeft: "1px solid var(--border)",
          background: "var(--bg)",
          display: "flex",
          flexDirection: "column",
          overflowY: "auto",
          boxShadow: "-4px 0 24px rgba(0,0,0,0.15)",
        }}>
          <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
            <span style={{ fontWeight: 700, fontSize: 14 }}>Детали запроса</span>
            <button
              onClick={() => setSelectedId(null)}
              style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: 20, lineHeight: 1, padding: "0 4px" }}
            >×</button>
          </div>
          <div style={{ flex: 1, overflowY: "auto" }}>
            <PromptLogDetailSlide payload={{ logId: selectedId }} />
          </div>
        </div>
      )}
    </div>
  );
}
