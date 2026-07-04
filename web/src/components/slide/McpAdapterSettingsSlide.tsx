import { useState } from "react";
import { useMcpAdapters, useSaveMcpAdapter, useToggleMcpAdapterAttached } from "@/hooks/useMcpAdapters";
import { useProjects } from "@/hooks/useProjects";
import { useAppStore } from "@/store";
import type { McpAdapter } from "@/types";

interface Props {
  payload: Record<string, unknown>;
}

const KINDS = ["docker-swarm", "portainer", "tavily", "openapi", "rest-manual", "graphql"];
const STATUSES = ["draft", "ready", "paused"];
const AUTH_TYPES = ["none", "bearer", "basic", "api-key"];

interface AdapterForm {
  name: string; kind: string; status: string; authType: string;
  baseUrl: string; schemaUrl: string; readOnly: boolean;
  headers: string; notes: string;
  managerEndpoint: string; apiVersion: string; tlsMode: string;
  tlsCertPath: string; tlsKeyPath: string; tlsCaPath: string; tlsServerName: string;
  portainerUrl: string; portainerEnvironmentId: string; portainerAuthMode: string;
  portainerApiKey: string; portainerBearerToken: string; portainerGatewayApiVersion: string;
  portainerUseGateway: boolean;
  tavilyApiKey: string;
}

function blankForm(): AdapterForm {
  return {
    name: "", kind: "openapi", status: "draft", authType: "none",
    baseUrl: "", schemaUrl: "", readOnly: true,
    headers: "{}", notes: "",
    managerEndpoint: "", apiVersion: "", tlsMode: "https",
    tlsCertPath: "", tlsKeyPath: "", tlsCaPath: "", tlsServerName: "",
    portainerUrl: "", portainerEnvironmentId: "", portainerAuthMode: "x-api-key",
    portainerApiKey: "", portainerBearerToken: "", portainerGatewayApiVersion: "",
    portainerUseGateway: true,
    tavilyApiKey: "",
  };
}

function adapterToForm(a: McpAdapter): AdapterForm {
  const s = (a.settingsJson ?? {}) as Record<string, string | boolean>;
  const h = (a.headersJson ?? {}) as Record<string, string>;
  const rawApiKey = typeof h["X-API-Key"] === "string" ? h["X-API-Key"] : "";
  const rawAuth = typeof h.Authorization === "string" ? h.Authorization : "";
  const bearerToken = rawAuth.startsWith("Bearer ") ? rawAuth.slice(7) : "";
  return {
    name: a.name ?? "", kind: a.kind ?? "openapi", status: a.status ?? "draft", authType: a.authType ?? "none",
    baseUrl: a.baseUrl ?? "", schemaUrl: a.schemaUrl ?? "", readOnly: a.readOnly !== false,
    headers: JSON.stringify(h, null, 2), notes: a.notes ?? "",
    managerEndpoint: String(s.managerEndpoint ?? a.baseUrl ?? ""),
    apiVersion: String(s.apiVersion ?? ""),
    tlsMode: String(s.tlsMode ?? "https"),
    tlsCertPath: String(s.tlsCertPath ?? ""), tlsKeyPath: String(s.tlsKeyPath ?? ""),
    tlsCaPath: String(s.tlsCaPath ?? ""), tlsServerName: String(s.tlsServerName ?? ""),
    portainerUrl: String(s.portainerUrl ?? a.baseUrl ?? ""),
    portainerEnvironmentId: String(s.portainerEnvironmentId ?? ""),
    portainerAuthMode: String(s.portainerAuthMode ?? (rawApiKey ? "x-api-key" : bearerToken ? "bearer" : "headers-only")),
    portainerApiKey: String(s.portainerApiKey ?? rawApiKey ?? ""),
    portainerBearerToken: String(s.portainerBearerToken ?? bearerToken ?? ""),
    portainerGatewayApiVersion: String(s.portainerGatewayApiVersion ?? ""),
    portainerUseGateway: String(s.portainerUseGateway ?? "true") !== "false",
    tavilyApiKey: String(s.tavilyApiKey ?? ""),
  };
}

export function McpAdapterSettingsSlide({ payload }: Props) {
  const { selectedProjectId, openSlidePanel } = useAppStore();
  const { data: projects = [] } = useProjects();
  const { data: adapters = [] } = useMcpAdapters();
  const project = projects.find((p) => p.id === selectedProjectId);

  const adapterId = payload.adapterId as string | undefined;
  const isCreate = Boolean(payload.create);
  const existing = adapters.find((a) => a.id === adapterId) ?? null;
  const attachedIds = (project?.projectMemory?.preferencesJson?.mcpAdapterIds as string[] | undefined) ?? [];
  const attached = existing ? attachedIds.includes(existing.id) : false;

  const [form, setForm] = useState<AdapterForm>(existing ? adapterToForm(existing) : blankForm());
  const { mutateAsync: save, isPending } = useSaveMcpAdapter(isCreate ? null : (adapterId ?? null));
  const { mutate: toggleAttach } = useToggleMcpAdapterAttached(selectedProjectId);

  const f = (key: keyof AdapterForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));

  const handleSave = async () => {
    const settingsJson: Record<string, unknown> = {};
    if (form.kind === "docker-swarm") {
      Object.assign(settingsJson, { managerEndpoint: form.managerEndpoint, apiVersion: form.apiVersion, tlsMode: form.tlsMode, tlsCertPath: form.tlsCertPath, tlsKeyPath: form.tlsKeyPath, tlsCaPath: form.tlsCaPath, tlsServerName: form.tlsServerName });
    } else if (form.kind === "portainer") {
      Object.assign(settingsJson, { portainerUrl: form.portainerUrl, portainerEnvironmentId: form.portainerEnvironmentId, portainerAuthMode: form.portainerAuthMode, portainerApiKey: form.portainerApiKey, portainerBearerToken: form.portainerBearerToken, portainerGatewayApiVersion: form.portainerGatewayApiVersion, portainerUseGateway: form.portainerUseGateway, tlsMode: form.tlsMode, tlsCertPath: form.tlsCertPath, tlsKeyPath: form.tlsKeyPath, tlsCaPath: form.tlsCaPath });
    } else if (form.kind === "tavily") {
      Object.assign(settingsJson, { tavilyApiKey: form.tavilyApiKey });
    }

    let headersJson: Record<string, string> = {};
    try { headersJson = JSON.parse(form.headers); } catch { /* ignore */ }

    const resolvedBaseUrl = form.kind === "portainer"
      ? form.portainerUrl
      : form.kind === "docker-swarm"
        ? form.managerEndpoint
        : form.baseUrl;

    await save({ name: form.name, kind: form.kind, status: form.status, authType: form.authType, baseUrl: resolvedBaseUrl, schemaUrl: form.schemaUrl, readOnly: form.readOnly, headersJson, notes: form.notes, settingsJson });
    openSlidePanel("mcp-adapters");
  };

  const showDockerSwarm = form.kind === "docker-swarm";
  const showPortainer = form.kind === "portainer";
  const showTavily = form.kind === "tavily";

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
      {existing && (
        <div className="mini-card">
          <div className="kv-grid">
            <div className="kv-row"><div className="kv-label">Adapter ID</div><div className="kv-value" style={{ fontSize: 11 }}>{existing.id}</div></div>
            <div className="kv-row"><div className="kv-label">Attached</div><div className="kv-value">{attached ? "yes" : "no"}</div></div>
          </div>
          <button className="btn secondary" style={{ marginTop: 8 }} onClick={() => toggleAttach(existing.id)}>
            {attached ? "Detach from project" : "Attach to project"}
          </button>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Name</div>
          <input className="field" value={form.name} onChange={f("name")} placeholder="docker-swarm-main" style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Kind</div>
          <select className="select" value={form.kind} onChange={f("kind")} style={{ width: "100%" }}>
            {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Status</div>
          <select className="select" value={form.status} onChange={f("status")} style={{ width: "100%" }}>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>Auth Type</div>
          <select className="select" value={form.authType} onChange={f("authType")} style={{ width: "100%" }}>
            {AUTH_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        {!showDockerSwarm && !showPortainer && !showTavily && (
          <>
            <div>
              <div className="section-title" style={{ marginBottom: 4 }}>Base URL</div>
              <input className="field" value={form.baseUrl} onChange={f("baseUrl")} placeholder="https://api.example.com" style={{ width: "100%", boxSizing: "border-box" }} />
            </div>
            <div>
              <div className="section-title" style={{ marginBottom: 4 }}>Schema URL</div>
              <input className="field" value={form.schemaUrl} onChange={f("schemaUrl")} placeholder="https://api.example.com/openapi.json" style={{ width: "100%", boxSizing: "border-box" }} />
            </div>
          </>
        )}
        <div style={{ gridColumn: "1/-1" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 13 }}>
            <input type="checkbox" checked={form.readOnly} onChange={f("readOnly")} /> Read-only adapter policy
          </label>
        </div>
      </div>

      {showDockerSwarm && (
        <div className="mini-card">
          <div className="item-title">Docker Swarm Connection</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10 }}>
            {([["managerEndpoint", "Manager Endpoint", "https://swarm.example.com"], ["apiVersion", "API Version", "v1.46"], ["tlsCertPath", "TLS Cert Path", "/run/secrets/swarm-client.crt"], ["tlsKeyPath", "TLS Key Path", "/run/secrets/swarm-client.key"], ["tlsCaPath", "TLS CA Path", "/run/secrets/swarm-ca.pem"], ["tlsServerName", "TLS Server Name", "swarm-manager.internal"]] as [keyof AdapterForm, string, string][]).map(([key, label, ph]) => (
              <div key={key}>
                <div className="section-title" style={{ marginBottom: 4 }}>{label}</div>
                <input className="field" value={form[key] as string} onChange={f(key)} placeholder={ph} style={{ width: "100%", boxSizing: "border-box" }} />
              </div>
            ))}
            <div>
              <div className="section-title" style={{ marginBottom: 4 }}>TLS Mode</div>
              <select className="select" value={form.tlsMode} onChange={f("tlsMode")} style={{ width: "100%" }}>
                {["https", "https_insecure", "mtls_external", "http"].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>
        </div>
      )}

      {showTavily && (
        <div className="mini-card">
          <div className="item-title">Tavily Web Search</div>
          <div style={{ marginTop: 10 }}>
            <div className="section-title" style={{ marginBottom: 4 }}>Tavily API Key</div>
            <input className="field" value={form.tavilyApiKey} onChange={f("tavilyApiKey")} placeholder="tvly-xxxxxxxxxxxxxxxxxxxxxxxxxxxx" style={{ width: "100%", boxSizing: "border-box" }} />
            <div className="hint" style={{ marginTop: 4 }}>Сохраняется как Authorization: Bearer tvly-...</div>
          </div>
        </div>
      )}

      {showPortainer && (
        <div className="mini-card">
          <div className="item-title">Portainer Connection</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10 }}>
            {([["portainerUrl", "Portainer URL", "https://portainer.example.com:9443"], ["portainerEnvironmentId", "Environment ID", "1"], ["portainerGatewayApiVersion", "Gateway API Version", "v1.46"], ["portainerApiKey", "API Key", "ptr_xxx"], ["portainerBearerToken", "Bearer Token", "eyJhbGciOi..."]] as [keyof AdapterForm, string, string][]).map(([key, label, ph]) => (
              <div key={key}>
                <div className="section-title" style={{ marginBottom: 4 }}>{label}</div>
                <input className="field" value={form[key] as string} onChange={f(key)} placeholder={ph} style={{ width: "100%", boxSizing: "border-box" }} />
              </div>
            ))}
            <div>
              <div className="section-title" style={{ marginBottom: 4 }}>Auth Mode</div>
              <select className="select" value={form.portainerAuthMode} onChange={f("portainerAuthMode")} style={{ width: "100%" }}>
                {["x-api-key", "bearer", "headers-only"].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div style={{ gridColumn: "1/-1" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 13 }}>
                <input type="checkbox" checked={form.portainerUseGateway} onChange={f("portainerUseGateway")} /> Enable Docker gateway for environment
              </label>
            </div>
          </div>
        </div>
      )}

      <div>
        <div className="section-title" style={{ marginBottom: 4 }}>Headers (JSON)</div>
        <textarea className="textarea" value={form.headers} onChange={f("headers")} rows={3} style={{ width: "100%", boxSizing: "border-box", resize: "vertical" }} />
      </div>
      <div>
        <div className="section-title" style={{ marginBottom: 4 }}>Notes</div>
        <textarea className="textarea" value={form.notes} onChange={f("notes")} rows={2} placeholder="Какие endpoints и policy здесь нужны" style={{ width: "100%", boxSizing: "border-box", resize: "vertical" }} />
      </div>

      <div style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
        <button className="btn secondary" onClick={() => openSlidePanel("mcp-adapters")}>← Back</button>
        <button className="btn" onClick={handleSave} disabled={isPending || !form.name}>
          {isPending ? "Сохраняем…" : isCreate ? "Create Adapter" : "Save Adapter"}
        </button>
      </div>
    </div>
  );
}
