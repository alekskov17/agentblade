import { useState } from "react";
import { useAppStore } from "@/store";
import { useProjects } from "@/hooks/useProjects";
import {
  useRagSources,
  useCreateRagSource,
  useEnqueueRagIndex,
  useDeleteRagSource,
  type KnowledgeSource,
} from "@/hooks/useRagSources";
import { ConfirmModal } from "@/components/ConfirmModal";

function StatusBadge({ status }: { status: KnowledgeSource["status"] }) {
  const map: Record<KnowledgeSource["status"], { label: string; color: string }> = {
    pending:  { label: "pending",  color: "#9ca3af" },
    indexing: { label: "indexing", color: "#f59e0b" },
    ready:    { label: "ready",    color: "#22c55e" },
    failed:   { label: "failed",   color: "#ef4444" },
  };
  const { label, color } = map[status] ?? { label: status, color: "#9ca3af" };
  return (
    <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4,
      background: `${color}20`, color, border: `1px solid ${color}40` }}>
      {label}
    </span>
  );
}

export function RagSourcesSlide() {
  const { selectedProjectId, closeSlidePanel, openSlidePanel } = useAppStore();
  const { data: projects = [] } = useProjects();
  const project = projects.find((p) => p.id === selectedProjectId);

  const { data: sources = [], isLoading } = useRagSources(selectedProjectId);
  const { mutateAsync: createSource, isPending: creating } = useCreateRagSource(selectedProjectId);
  const { mutate: enqueueIndex } = useEnqueueRagIndex();
  const { mutateAsync: deleteSource } = useDeleteRagSource(selectedProjectId);

  const [showForm, setShowForm] = useState(false);
  const [rootPath, setRootPath] = useState(project?.workspace?.rootPath ?? "");
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  async function handleCreate() {
    if (!rootPath.trim()) return;
    await createSource({ rootPath: rootPath.trim() });
    setShowForm(false);
    setRootPath("");
  }

  const readyCount = sources.filter((s) => s.status === "ready").length;
  const indexingCount = sources.filter((s) => s.status === "indexing").length;

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="mini-card">
        <div className="kv-grid">
          <div className="kv-row"><div className="kv-label">Sources</div><div className="kv-value">{sources.length}</div></div>
          <div className="kv-row"><div className="kv-label">Ready</div><div className="kv-value">{readyCount}</div></div>
          <div className="kv-row"><div className="kv-label">Indexing</div><div className="kv-value">{indexingCount}</div></div>
        </div>
      </div>

      {showForm && (
        <div className="mini-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="item-title">New Knowledge Source</div>
          <label style={{ fontSize: 12, opacity: 0.7 }}>Root path</label>
          <input
            className="input"
            style={{ fontSize: 12 }}
            value={rootPath}
            onChange={(e) => setRootPath(e.target.value)}
            placeholder="/workspace/project"
          />
          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
              onClick={() => setShowForm(false)}>Cancel</button>
            <button className="btn" style={{ fontSize: 11, padding: "3px 8px" }}
              disabled={creating || !rootPath.trim()} onClick={handleCreate}>
              {creating ? "Creating…" : "Create"}
            </button>
          </div>
        </div>
      )}

      {isLoading && <div className="hint" style={{ padding: "8px 0" }}>Loading…</div>}

      {!isLoading && sources.length === 0 && (
        <div className="mini-card">
          <div className="item-title">No knowledge sources</div>
          <div className="hint" style={{ marginTop: 4 }}>
            Добавь источник чтобы агент мог искать по файлам через RAG.
          </div>
        </div>
      )}

      {sources.map((source) => (
        <div key={source.id} className="mini-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <StatusBadge status={source.status} />
                <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4,
                  background: "#3b82f620", color: "#60a5fa", border: "1px solid #3b82f640" }}>
                  {source.kind}
                </span>
              </div>
              <div className="hint" style={{ marginTop: 4, fontSize: 11, wordBreak: "break-all" }}>
                {source.rootPath}
              </div>
              {source.lastIndexedAt && (
                <div className="hint" style={{ fontSize: 10, marginTop: 2 }}>
                  Indexed: {new Date(source.lastIndexedAt).toLocaleString()}
                </div>
              )}
              {source.status === "failed" && source.lastErrorText && (
                <div style={{ fontSize: 10, color: "#ef4444", marginTop: 4 }}>
                  {source.lastErrorText}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
              onClick={() => openSlidePanel("rag-source-detail", { sourceId: source.id } as Record<string, unknown>)}>
              Files
            </button>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
              disabled={source.status === "indexing"}
              onClick={() => enqueueIndex(source.id)}>
              {source.status === "indexing" ? "Indexing…" : "Re-index"}
            </button>
            <button className="btn secondary"
              style={{ fontSize: 11, padding: "3px 8px", color: "var(--danger, #dc2626)" }}
              onClick={() => setDeleteTarget(source.id)}>
              Delete
            </button>
          </div>
        </div>
      ))}

      <div style={{ display: "flex", gap: 8, justifyContent: "space-between", paddingTop: 4 }}>
        <button className="btn secondary" onClick={closeSlidePanel}>Close</button>
        <button className="btn" onClick={() => { setRootPath(project?.workspace?.rootPath ?? ""); setShowForm(true); }}>
          Add Source
        </button>
      </div>

      {deleteTarget && (
        <ConfirmModal
          title="Delete Knowledge Source"
          message="Delete this knowledge source and all its indexed data?"
          confirmLabel="Delete"
          onConfirm={async () => { await deleteSource(deleteTarget); setDeleteTarget(null); }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
