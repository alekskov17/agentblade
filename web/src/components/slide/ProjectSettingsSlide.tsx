import { useEffect, useState } from "react";
import { useProjects } from "@/hooks/useProjects";
import { useSaveProjectSettings } from "@/hooks/useProjects";
import { useAppStore } from "@/store";

const MODELS = ["gpt-5.5", "gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini", "gpt-4o", "o4-mini", "claude-opus-4-8", "claude-sonnet-4-6"];
const PROVIDERS = ["openai", "openrouter", "anthropic", "custom"];

export function ProjectSettingsSlide() {
  const { selectedProjectId, closeSlidePanel, openSlidePanel } = useAppStore();
  const { data: projects = [] } = useProjects();
  const project = projects.find((p) => p.id === selectedProjectId);
  const { mutateAsync: saveSettings, isPending } = useSaveProjectSettings(selectedProjectId);

  const apiSettings = (project?.projectMemory?.preferencesJson as Record<string, unknown> | undefined)?.apiSettings as Record<string, string> ?? {};

  const [model, setModel] = useState(project?.defaultModel ?? "gpt-4.1-mini");
  const [provider, setProvider] = useState(String(apiSettings.provider ?? "openai"));
  const [apiKey, setApiKey] = useState(String(apiSettings.apiKey ?? ""));

  if (!project) return <div style={{ padding: 16 }} className="hint">Проект не выбран.</div>;

  useEffect(() => {
    setModel(project.defaultModel ?? "gpt-4.1-mini");
    setProvider(String(apiSettings.provider ?? "openai"));
    setApiKey(String(apiSettings.apiKey ?? ""));
  }, [project.id, project.defaultModel, apiSettings.provider, apiSettings.apiKey]);

  const save = async () => {
    await saveSettings({
      defaultModel: model,
      apiProvider: provider,
      apiKey,
    });
    closeSlidePanel();
  };

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="mini-card">
        <div className="item-title">Model & Provider</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Model</div>
            <input
              className="field"
              list="project-model-options"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="gpt-5.5"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
            <datalist id="project-model-options">
              {MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
            </datalist>
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>API Provider</div>
            <select className="select" value={provider} onChange={(e) => setProvider(e.target.value)} style={{ width: "100%" }}>
              {PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>API Key</div>
            <input
              className="field"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-..."
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
        </div>
      </div>

      <div className="mini-card">
        <div className="item-title">Overview</div>
        <div className="kv-grid" style={{ marginTop: 8 }}>
          <div className="kv-row"><div className="kv-label">Name</div><div className="kv-value">{project.name}</div></div>
          <div className="kv-row"><div className="kv-label">Slug</div><div className="kv-value">{project.slug}</div></div>
          <div className="kv-row"><div className="kv-label">Policy</div><div className="kv-value">{project.policyMode}</div></div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn secondary" onClick={() => openSlidePanel("mcp-servers")} style={{ flex: 1 }}>
          MCP Servers
        </button>
        <button className="btn secondary" onClick={() => openSlidePanel("memory-settings")} style={{ flex: 1 }}>
          Memory
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button className="btn secondary" onClick={closeSlidePanel}>Отмена</button>
        <button className="btn" onClick={save} disabled={isPending}>
          {isPending ? "Сохраняем…" : "Save Settings"}
        </button>
      </div>
    </div>
  );
}
