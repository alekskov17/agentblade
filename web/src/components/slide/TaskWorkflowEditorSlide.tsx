import { useState, useEffect } from "react";
import { useAppStore } from "@/store";
import { useTaskWorkflows, useTaskWorkflowExecutions, useSaveTaskWorkflow, usePublishTaskWorkflow, useAssignTaskWorkflow } from "@/hooks/useTaskWorkflows";
import type { TaskWorkflowDefinition } from "@/types";

interface Props {
  payload: Record<string, unknown>;
}

function getExecutionDisplayState(execution: {
  status: string;
  waitingReason?: string | null;
  resultJson?: Record<string, unknown>;
  stateJson?: Record<string, unknown>;
} | null) {
  if (!execution) {
    return {
      status: "idle",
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
    waitingReason,
    isWaitingForUser,
  };
}

function jsonText(val: unknown, fallback: unknown): string {
  return JSON.stringify(val ?? fallback, null, 2);
}

export function TaskWorkflowEditorSlide({ payload }: Props) {
  const { selectedProjectId, closeSlidePanel } = useAppStore();
  const workflowId = payload.workflowId as string | undefined;

  const { data: workflows = [] } = useTaskWorkflows(selectedProjectId);
  const definition = workflows.find((w) => w.id === workflowId) ?? null;

  const { data: executions = [] } = useTaskWorkflowExecutions(workflowId ?? null);
  const { mutateAsync: save, isPending: saving } = useSaveTaskWorkflow(selectedProjectId);
  const { mutate: publish, isPending: publishing } = usePublishTaskWorkflow(selectedProjectId);
  const { mutate: assign } = useAssignTaskWorkflow(selectedProjectId);

  const [form, setForm] = useState({ name: "", slug: "", description: "", nodesJson: "[]", edgesJson: "[]", graphMetaJson: "{}", stateMapJson: "{}" });

  useEffect(() => {
    if (!definition) return;
    const versions = definition.versions ?? [];
    const editableVersion =
      versions.find((v) => v.status === "draft") ?? definition.activeVersion ?? null;
    const rawGraph = (editableVersion?.graphJson ?? definition.graphJson) as {
      nodes?: unknown[]; edges?: unknown[]; meta?: unknown; [k: string]: unknown;
    } | null ?? {};
    const { nodes, edges, meta, ...rest } = rawGraph;
    const graphMeta = Object.keys(rest).length ? rest : (meta ?? { version: 1, startNodeKey: "start" });
    setForm({
      name: definition.name ?? "",
      slug: definition.slug ?? "",
      description: definition.description ?? "",
      nodesJson: jsonText(nodes, []),
      edgesJson: jsonText(edges, []),
      graphMetaJson: jsonText(graphMeta, { version: 1, startNodeKey: "start" }),
      stateMapJson: jsonText(editableVersion?.topLevelStateMapJson ?? definition.topLevelStateMapJson, {}),
    });
  }, [definition?.id]);

  const waitingExecution = executions.find((e) => e.status === "waiting")
    ?? executions.find((e) => String(e.waitingReason || "").trim().length > 0)
    ?? null;
  const waitingDisplay = getExecutionDisplayState(waitingExecution);

  const parseJson = (s: string) => { try { return JSON.parse(s); } catch { return null; } };

  const handleSave = async () => {
    if (!workflowId) return;
    const graphJson = { meta: parseJson(form.graphMetaJson), nodes: parseJson(form.nodesJson) ?? [], edges: parseJson(form.edgesJson) ?? [] };
    const data: Partial<TaskWorkflowDefinition> = { name: form.name, slug: form.slug, description: form.description, graphJson, topLevelStateMapJson: parseJson(form.stateMapJson) };
    await save({ id: workflowId, data });
  };

  if (!definition) {
    return <div style={{ padding: 16 }} className="hint">Workflow не найден.</div>;
  }

  const f = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((p) => ({ ...p, [key]: e.target.value }));

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Meta */}
      <div className="mini-card">
        <div className="kv-grid">
          <div className="kv-row"><div className="kv-label">Status</div><div className="kv-value">{definition.activeVersion?.status ?? definition.status ?? "draft"}</div></div>
          <div className="kv-row"><div className="kv-label">Version</div><div className="kv-value">{definition.currentVersionNo ?? 1}</div></div>
        </div>
      </div>

      {/* Basic fields */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Name</div>
          <input className="field" value={form.name} onChange={f("name")} style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Slug</div>
          <input className="field" value={form.slug} onChange={f("slug")} style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div style={{ gridColumn: "1/-1" }}>
          <div className="section-title" style={{ marginBottom: 4 }}>Description</div>
          <textarea className="textarea" value={form.description} onChange={f("description")} rows={2}
            style={{ width: "100%", boxSizing: "border-box", resize: "vertical" }} />
        </div>
      </div>

      {/* State map + Graph */}
      <div>
        <div className="section-title" style={{ marginBottom: 4 }}>Top Level State Map (JSON)</div>
        <textarea className="textarea" value={form.stateMapJson} onChange={f("stateMapJson")} rows={4}
          style={{ width: "100%", boxSizing: "border-box", resize: "vertical", fontFamily: "monospace", fontSize: 12 }} />
      </div>

      <details>
        <summary className="section-title" style={{ cursor: "pointer" }}>Raw JSON Model</summary>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10 }}>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Graph Meta</div>
            <textarea className="textarea" value={form.graphMetaJson} onChange={f("graphMetaJson")} rows={4}
              style={{ width: "100%", boxSizing: "border-box", resize: "vertical", fontFamily: "monospace", fontSize: 12 }} />
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Nodes (JSON array)</div>
            <textarea className="textarea" value={form.nodesJson} onChange={f("nodesJson")} rows={4}
              style={{ width: "100%", boxSizing: "border-box", resize: "vertical", fontFamily: "monospace", fontSize: 12 }} />
          </div>
          <div style={{ gridColumn: "1/-1" }}>
            <div className="section-title" style={{ marginBottom: 4 }}>Edges (JSON array)</div>
            <textarea className="textarea" value={form.edgesJson} onChange={f("edgesJson")} rows={4}
              style={{ width: "100%", boxSizing: "border-box", resize: "vertical", fontFamily: "monospace", fontSize: 12 }} />
          </div>
        </div>
      </details>

      {/* Waiting user input */}
      {waitingExecution && (
        <div className="mini-card">
          <div className="item-title">Waiting In Chat</div>
          <div className="hint" style={{ marginTop: 4 }}>
            Execution ждёт подтверждение на узле: <strong>{waitingExecution.currentNodeKey ?? "n/a"}</strong>
            {waitingDisplay.waitingReason ? ` — ${waitingDisplay.waitingReason}` : ""}
          </div>
          <div className="hint" style={{ marginTop: 8 }}>
            Подтверждение и уточнения нужно отправлять в общем чате задачи. Редактор показывает только состояние выполнения.
          </div>
        </div>
      )}

      {/* Executions */}
      {executions.length > 0 && (
        <div className="mini-card">
          <div className="item-title">Execution Timeline</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 8 }}>
            {executions.slice(0, 5).map((ex) => (
              <div key={ex.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "4px 0", borderBottom: "1px solid var(--border)" }}>
                <span style={{ opacity: 0.5 }}>{ex.id.slice(0, 8)}</span>
                {ex.currentNodeKey && <span style={{ opacity: 0.7 }}>→ {ex.currentNodeKey}</span>}
                <span style={{ opacity: 0.7 }}>{getExecutionDisplayState(ex).status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Footer actions */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between" }}>
        <button className="btn secondary" onClick={closeSlidePanel}>Close</button>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn secondary" onClick={() => {
            const url = `/workflow-builder?workflowId=${definition.id}${selectedProjectId ? `&projectId=${selectedProjectId}` : ""}`;
            window.open(url, "_blank");
          }}>Full Editor ↗</button>
          <button className="btn secondary" onClick={() => assign(definition.id)}>Assign</button>
          <button className="btn secondary" onClick={() => publish(definition.id)} disabled={publishing}>
            {publishing ? "…" : "Publish"}
          </button>
          <button className="btn" onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : "Save Draft"}
          </button>
        </div>
      </div>
    </div>
  );
}
