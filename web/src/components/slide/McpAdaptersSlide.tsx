import { useState } from "react";
import { useProjects } from "@/hooks/useProjects";
import { useAppStore } from "@/store";
import { useMcpAdapters, useDeleteMcpAdapter, useToggleMcpAdapterAttached } from "@/hooks/useMcpAdapters";
import { ConfirmModal } from "@/components/ConfirmModal";
import type { McpAdapter } from "@/types";

function getAttachedIds(project: { projectMemory?: { preferencesJson?: { mcpAdapterIds?: string[] } } } | undefined): string[] {
  const ids = project?.projectMemory?.preferencesJson?.mcpAdapterIds;
  return Array.isArray(ids) ? ids : [];
}

function Badge({ label, variant }: { label: string; variant?: "ok" | "off" | "write" }) {
  const color = variant === "ok" ? "#22c55e" : variant === "off" ? "#9ca3af" : variant === "write" ? "#ef4444" : "#60a5fa";
  return (
    <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4, background: color + "20", color, border: `1px solid ${color}40` }}>
      {label}
    </span>
  );
}

export function McpAdaptersSlide() {
  const { selectedProjectId, closeSlidePanel, openSlidePanel } = useAppStore();
  const { data: projects = [] } = useProjects();
  const { data: adapters = [], isLoading } = useMcpAdapters();
  const { mutateAsync: deleteAdapter } = useDeleteMcpAdapter();
  const { mutate: toggleAttach } = useToggleMcpAdapterAttached(selectedProjectId);

  const project = projects.find((p) => p.id === selectedProjectId);
  const attachedIds = getAttachedIds(project);
  const [deleteTarget, setDeleteTarget] = useState<McpAdapter | null>(null);

  const sorted = [...adapters].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="mini-card">
        <div className="kv-grid">
          <div className="kv-row"><div className="kv-label">Adapters</div><div className="kv-value">{adapters.length}</div></div>
          <div className="kv-row"><div className="kv-label">Attached</div><div className="kv-value">{attachedIds.length}</div></div>
          <div className="kv-row"><div className="kv-label">Read-only</div><div className="kv-value">{adapters.filter((a) => a.readOnly !== false).length}</div></div>
        </div>
      </div>

      {isLoading && <div className="hint">Загрузка…</div>}

      {!isLoading && sorted.length === 0 && (
        <div className="mini-card">
          <div className="item-title">No adapters yet</div>
          <div className="hint" style={{ marginTop: 4 }}>
            Создай adapter для Docker Swarm, OpenAPI или любого REST API.
          </div>
        </div>
      )}

      {sorted.map((adapter) => {
        const attached = attachedIds.includes(adapter.id);
        return (
          <div key={adapter.id} className="mini-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              <div>
                <div className="item-title">{adapter.name || "unnamed adapter"}</div>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
                  <Badge label={attached ? "attached" : "detached"} variant={attached ? "ok" : "off"} />
                  <Badge label={adapter.kind ?? "openapi"} />
                  <Badge label={adapter.status ?? "draft"} />
                  {adapter.readOnly !== false ? <Badge label="read-only" variant="ok" /> : <Badge label="write-enabled" variant="write" />}
                </div>
              </div>
              <div className="hint" style={{ fontSize: 11, textAlign: "right", maxWidth: 140, wordBreak: "break-all" }}>
                {adapter.baseUrl ?? adapter.schemaUrl ?? "—"}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
              <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
                onClick={() => toggleAttach(adapter.id)}>
                {attached ? "Detach" : "Attach"}
              </button>
              <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
                onClick={() => openSlidePanel("mcp-adapter-settings", { adapterId: adapter.id } as Record<string, unknown>)}>
                Settings
              </button>
              <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px", color: "var(--danger, #dc2626)" }}
                onClick={() => setDeleteTarget(adapter)}>
                Delete
              </button>
            </div>
          </div>
        );
      })}

      <div style={{ display: "flex", gap: 8, justifyContent: "space-between", paddingTop: 4 }}>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn secondary" onClick={closeSlidePanel}>Close</button>
          <button className="btn secondary" onClick={() => openSlidePanel("mcp-servers")}>MCP Servers</button>
        </div>
        <button className="btn" onClick={() => openSlidePanel("mcp-adapter-settings", { create: true } as Record<string, unknown>)}>
          Create Adapter
        </button>
      </div>

      {deleteTarget && (
        <ConfirmModal
          title="Delete MCP Adapter"
          message={`Delete adapter "${deleteTarget.name}"?`}
          confirmLabel="Delete"
          onConfirm={async () => { await deleteAdapter(deleteTarget.id); setDeleteTarget(null); }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
