import { useState } from "react";
import { useProjects } from "@/hooks/useProjects";
import { useAppStore } from "@/store";
import { useSaveMcpServer, useTestMcpServer } from "@/hooks/useMcpServers";
import type { McpServer } from "@/types";

interface Props {
  payload: Record<string, unknown>;
}

function blankForm(): McpServerForm {
  return { name: "", transport: "stdio", enabled: true, allowWriteTools: false, command: "", args: "[]", cwd: "", url: "", headers: "{}", env: "{}", timeoutMs: "", contextHint: "" };
}

interface McpServerForm {
  name: string; transport: string; enabled: boolean; allowWriteTools: boolean;
  command: string; args: string; cwd: string; url: string; headers: string; env: string; timeoutMs: string;
  contextHint: string;
}

function serverToForm(s: McpServer): McpServerForm {
  return {
    name: s.name ?? "",
    transport: s.transport ?? "stdio",
    enabled: s.enabled !== false,
    allowWriteTools: Boolean(s.allowWriteTools),
    command: s.command ?? "",
    args: JSON.stringify(Array.isArray(s.args) ? s.args : [], null, 2),
    cwd: s.cwd ?? "",
    url: s.url ?? "",
    headers: JSON.stringify(s.headers ?? {}, null, 2),
    env: JSON.stringify(s.env ?? {}, null, 2),
    timeoutMs: s.timeoutMs == null ? "" : String(s.timeoutMs),
    contextHint: s.contextHint ?? "",
  };
}

function parseJson<T>(raw: string, fallback: T): T {
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export function McpServerSettingsSlide({ payload }: Props) {
  const { selectedProjectId, openSlidePanel } = useAppStore();
  const { data: projects = [] } = useProjects();
  const project = projects.find((p) => p.id === selectedProjectId);

  const serverName = payload.serverName as string | undefined;
  const isCreate = Boolean(payload.create);
  const servers = (project?.projectMemory?.preferencesJson?.mcpServers ?? []) as McpServer[];
  const existing = servers.find((s) => s.name === serverName) ?? null;
  const isSystem = existing?.sourceType === "system";
  const isGenerated = existing?.sourceType === "adapter";

  const [form, setForm] = useState<McpServerForm>(existing ? serverToForm(existing) : blankForm());
  const [catalog, setCatalog] = useState<Record<string, unknown> | null>(null);

  const { mutateAsync: save, isPending } = useSaveMcpServer(selectedProjectId);
  const { mutateAsync: test, isPending: testing } = useTestMcpServer(selectedProjectId);

  const f = (key: keyof McpServerForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));

  const handleSave = async () => {
    const data: Partial<McpServer> = {
      name: form.name,
      transport: form.transport as McpServer["transport"],
      enabled: form.enabled,
      allowWriteTools: form.allowWriteTools,
      command: form.command || undefined,
      args: parseJson<string[]>(form.args, []),
      cwd: form.cwd || undefined,
      url: form.url || undefined,
      headers: parseJson<Record<string, string>>(form.headers, {}),
      env: parseJson<Record<string, string>>(form.env, {}),
      timeoutMs: form.timeoutMs ? Number(form.timeoutMs) : undefined,
      contextHint: form.contextHint.trim() || undefined,
    };
    await save({ serverName: isCreate ? null : (serverName ?? null), data });
    openSlidePanel("mcp-servers");
  };

  const handleTest = async () => {
    if (!existing) return;
    const result = await test(existing.name);
    setCatalog(result.catalog as Record<string, unknown>);
  };

  const tools = Array.isArray((catalog as { tools?: unknown[] } | null)?.tools) ? (catalog as { tools: unknown[] }).tools : [];

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
      {isSystem && (
        <div className="mini-card">
          <div className="item-title">System Server</div>
          <div className="hint" style={{ marginTop: 4 }}>Встроен в платформу — конфигурировать не нужно.</div>
        </div>
      )}
      {isGenerated && (
        <div className="mini-card">
          <div className="item-title">Generated From Adapter</div>
          <div className="hint" style={{ marginTop: 4 }}>Управляется через attached adapter.</div>
          <button className="btn secondary" style={{ marginTop: 8 }}
            onClick={() => openSlidePanel("mcp-adapter-settings", { adapterId: existing?.sourceAdapterId } as Record<string, unknown>)}>
            Open Adapter
          </button>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div style={{ gridColumn: "1/-1" }}>
          <div className="section-title" style={{ marginBottom: 4 }}>Name</div>
          <input className="field" value={form.name} onChange={f("name")} placeholder="filesystem" style={{ width: "100%", boxSizing: "border-box" }} disabled={isSystem} />
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Transport</div>
          <select className="select" value={form.transport} onChange={f("transport")} style={{ width: "100%" }} disabled={isSystem}>
            <option value="stdio">stdio</option>
            <option value="streamable_http">streamable_http</option>
            <option value="sse">sse</option>
          </select>
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Timeout (ms)</div>
          <input className="field" type="number" value={form.timeoutMs} onChange={f("timeoutMs")} placeholder="30000" style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Command</div>
          <input className="field" value={form.command} onChange={f("command")} placeholder="npx @modelcontextprotocol/server-filesystem" style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>URL</div>
          <input className="field" value={form.url} onChange={f("url")} placeholder="http://localhost:3001/mcp" style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Working Directory</div>
          <input className="field" value={form.cwd} onChange={f("cwd")} placeholder="/workspace/project" style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div style={{ gridColumn: "1/-1", display: "flex", gap: 16 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 13 }}>
            <input type="checkbox" checked={form.enabled} onChange={f("enabled")} /> Active
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 13 }}>
            <input type="checkbox" checked={form.allowWriteTools} onChange={f("allowWriteTools")} /> Allow write tools
          </label>
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Args (JSON array)</div>
          <textarea className="textarea" value={form.args} onChange={f("args")} rows={3} placeholder='["/workspace"]' style={{ width: "100%", boxSizing: "border-box", resize: "vertical" }} />
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Headers (JSON)</div>
          <textarea className="textarea" value={form.headers} onChange={f("headers")} rows={3} placeholder='{"Authorization":"Bearer ..."}' style={{ width: "100%", boxSizing: "border-box", resize: "vertical" }} />
        </div>
        <div style={{ gridColumn: "1/-1" }}>
          <div className="section-title" style={{ marginBottom: 4 }}>Env (JSON)</div>
          <textarea className="textarea" value={form.env} onChange={f("env")} rows={3} placeholder='{"NODE_ENV":"production"}' style={{ width: "100%", boxSizing: "border-box", resize: "vertical" }} />
        </div>
        <div style={{ gridColumn: "1/-1" }}>
          <div className="section-title" style={{ marginBottom: 4 }}>Context Hint</div>
          <textarea
            className="textarea"
            value={form.contextHint}
            onChange={f("contextHint")}
            rows={4}
            placeholder={"Scope instructions for the agent when using this server.\nExample: Only manage Docker resources with label com.project=billing. Never touch resources belonging to other projects."}
            style={{ width: "100%", boxSizing: "border-box", resize: "vertical" }}
            disabled={isSystem}
          />
          <div className="hint" style={{ marginTop: 4, fontSize: 11 }}>
            Добавляется в системный промпт агента. Используй для ограничения области видимости — например, фильтрация по метке проекта в Portainer.
          </div>
        </div>
      </div>

      {existing && (
        <div className="mini-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div className="item-title">Capabilities</div>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }} onClick={handleTest} disabled={testing}>
              {testing ? "Testing…" : catalog ? "Refresh" : "Load Capabilities"}
            </button>
          </div>
          {catalog && (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              {tools.length === 0 && <div className="hint">No tools returned.</div>}
              {(tools as Array<{ name?: string; title?: string; description?: string; annotations?: { readOnlyHint?: boolean } }>).map((tool, i) => (
                <div key={i} style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border)", fontSize: 12 }}>
                  <div style={{ fontWeight: 600 }}>{tool.title ?? tool.name}</div>
                  {tool.description && <div className="hint" style={{ marginTop: 2 }}>{tool.description}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
        <button className="btn secondary" onClick={() => openSlidePanel("mcp-servers")}>← Back</button>
        {!isSystem && (
          <button className="btn" onClick={handleSave} disabled={isPending || !form.name}>
            {isPending ? "Сохраняем…" : isCreate ? "Add Server" : "Save Changes"}
          </button>
        )}
      </div>
    </div>
  );
}
