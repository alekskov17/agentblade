import { useState } from "react";
import { useProjects } from "@/hooks/useProjects";
import { useAppStore } from "@/store";
import type { Project } from "@/types";
import { useDeleteMcpServer, useToggleMcpServer } from "@/hooks/useMcpServers";
import { ConfirmModal } from "@/components/ConfirmModal";
import type { McpServer } from "@/types";

function getServers(project: Project | undefined): McpServer[] {
  const prefs = project?.projectMemory?.preferencesJson;
  const all = (prefs?.mcpServers ?? []) as McpServer[];
  return [...all].sort((a, b) => {
    const order = (s: McpServer) => s.sourceType === "system" ? 0 : s.sourceType === "adapter" ? 2 : 1;
    const diff = order(a) - order(b);
    return diff !== 0 ? diff : (a.name ?? "").localeCompare(b.name ?? "");
  });
}

function Badge({ label, variant }: { label: string; variant?: "ok" | "warn" | "off" | "write" }) {
  const bg = variant === "ok" ? "#22c55e20" : variant === "warn" ? "#f59e0b20" : variant === "off" ? "#6b728020" : variant === "write" ? "#ef444420" : "#3b82f620";
  const color = variant === "ok" ? "#22c55e" : variant === "warn" ? "#f59e0b" : variant === "off" ? "#9ca3af" : variant === "write" ? "#ef4444" : "#60a5fa";
  return (
    <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4, background: bg, color, border: `1px solid ${color}40` }}>
      {label}
    </span>
  );
}

export function McpServersSlide() {
  const { selectedProjectId, closeSlidePanel, openSlidePanel } = useAppStore();
  const { data: projects = [] } = useProjects();
  const project = projects.find((p) => p.id === selectedProjectId);
  const servers = getServers(project);

  const { mutateAsync: deleteServer } = useDeleteMcpServer(selectedProjectId);
  const { mutate: toggleServer } = useToggleMcpServer(selectedProjectId);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const prefs = project?.projectMemory?.preferencesJson;
  const systemCount = (prefs?.mcpServers as McpServer[] | undefined)?.filter((s) => s.sourceType === "system").length ?? 0;
  const manualCount = (prefs?.mcpServers as McpServer[] | undefined)?.filter((s) => !s.sourceType || s.sourceType === "manual").length ?? 0;
  const generatedCount = (prefs?.mcpServers as McpServer[] | undefined)?.filter((s) => s.sourceType === "adapter").length ?? 0;

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="mini-card">
        <div className="kv-grid">
          <div className="kv-row"><div className="kv-label">System</div><div className="kv-value">{systemCount}</div></div>
          <div className="kv-row"><div className="kv-label">Manual</div><div className="kv-value">{manualCount}</div></div>
          <div className="kv-row"><div className="kv-label">Generated</div><div className="kv-value">{generatedCount}</div></div>
        </div>
      </div>

      {servers.length === 0 && (
        <div className="mini-card">
          <div className="item-title">No MCP servers yet</div>
          <div className="hint" style={{ marginTop: 4 }}>Добавь первый MCP сервер и настрой transport, command или URL.</div>
        </div>
      )}

      {servers.map((server) => (
        <div key={server.name} className="mini-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
            <div>
              <div className="item-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {server.name}
                {server.sourceType === "system" && <Badge label="system" variant="ok" />}
              </div>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
                <Badge label={server.enabled === false ? "disabled" : "active"} variant={server.enabled === false ? "off" : "ok"} />
                <Badge label={server.sourceType === "adapter" ? "generated" : "manual"} />
                <Badge label={server.transport ?? "stdio"} />
                {server.allowWriteTools && <Badge label="write tools" variant="write" />}
              </div>
            </div>
            <div className="hint" style={{ fontSize: 11, textAlign: "right", maxWidth: 140, wordBreak: "break-all" }}>
              {server.command ?? server.url ?? "—"}
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
              onClick={() => openSlidePanel("mcp-server-settings", { serverName: server.name } as Record<string, unknown>)}>
              Settings
            </button>
            {server.sourceType === "adapter" ? (
              <>
                <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
                  onClick={() => openSlidePanel("mcp-adapter-settings", { adapterId: server.sourceAdapterId } as Record<string, unknown>)}>
                  Open Adapter
                </button>
              </>
            ) : server.sourceType !== "system" && (
              <>
                <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
                  onClick={() => toggleServer(server.name)}>
                  {server.enabled === false ? "Activate" : "Disable"}
                </button>
                <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px", color: "var(--danger, #dc2626)" }}
                  onClick={() => setDeleteTarget(server.name)}>
                  Delete
                </button>
              </>
            )}
          </div>
        </div>
      ))}

      <div style={{ display: "flex", gap: 8, justifyContent: "space-between", paddingTop: 4 }}>
        <button className="btn secondary" onClick={closeSlidePanel}>Close</button>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn secondary" onClick={() => openSlidePanel("mcp-adapters")}>Adapters</button>
          <button className="btn" onClick={() => openSlidePanel("mcp-server-settings", { create: true } as Record<string, unknown>)}>
            Add Server
          </button>
        </div>
      </div>

      {deleteTarget && (
        <ConfirmModal
          title="Delete MCP Server"
          message={`Delete MCP server "${deleteTarget}" from project settings?`}
          confirmLabel="Delete"
          onConfirm={async () => { await deleteServer(deleteTarget); setDeleteTarget(null); }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
