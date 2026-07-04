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
  const ragSearch = (project?.projectMemory?.preferencesJson as Record<string, unknown> | undefined)?.ragSearch as Record<string, unknown> ?? {};

  const [model, setModel] = useState(project?.defaultModel ?? "gpt-4.1-mini");
  const [provider, setProvider] = useState(String(apiSettings.provider ?? "openai"));
  const [apiKey, setApiKey] = useState(String(apiSettings.apiKey ?? ""));
  const [ragPostProcessingEnabled, setRagPostProcessingEnabled] = useState(ragSearch.postProcessingEnabled !== false);
  const [ragTopKBefore, setRagTopKBefore] = useState(String(ragSearch.topKBefore ?? 20));
  const [ragTopKAfter, setRagTopKAfter] = useState(String(ragSearch.topKAfter ?? 10));
  const [ragSimilarityThreshold, setRagSimilarityThreshold] = useState(String(ragSearch.similarityThreshold ?? 0.45));

  if (!project) return <div style={{ padding: 16 }} className="hint">Проект не выбран.</div>;

  useEffect(() => {
    setModel(project.defaultModel ?? "gpt-4.1-mini");
    setProvider(String(apiSettings.provider ?? "openai"));
    setApiKey(String(apiSettings.apiKey ?? ""));
    setRagPostProcessingEnabled(ragSearch.postProcessingEnabled !== false);
    setRagTopKBefore(String(ragSearch.topKBefore ?? 20));
    setRagTopKAfter(String(ragSearch.topKAfter ?? 10));
    setRagSimilarityThreshold(String(ragSearch.similarityThreshold ?? 0.45));
  }, [project.id, project.defaultModel, apiSettings.provider, apiSettings.apiKey, ragSearch.postProcessingEnabled, ragSearch.topKBefore, ragSearch.topKAfter, ragSearch.similarityThreshold]);

  const save = async () => {
    await saveSettings({
      defaultModel: model,
      apiProvider: provider,
      apiKey,
      ragPostProcessingEnabled,
      ragTopKBefore: Number(ragTopKBefore),
      ragTopKAfter: Number(ragTopKAfter),
      ragSimilarityThreshold: Number(ragSimilarityThreshold),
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

      <div className="mini-card">
        <div className="item-title">RAG Search</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={ragPostProcessingEnabled}
              onChange={(e) => setRagPostProcessingEnabled(e.target.checked)}
            />
            <span className="section-title" style={{ margin: 0 }}>Use Threshold + Heuristic Filtering</span>
          </label>
          <div className="hint" style={{ marginTop: -4 }}>
            Включено: используется threshold, heuristic и схема top-K before/after. Выключено: только raw vector top-K без фильтрации.
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Top-K Before</div>
            <input
              className="field"
              type="number"
              min={1}
              max={100}
              value={ragTopKBefore}
              onChange={(e) => setRagTopKBefore(e.target.value)}
              disabled={!ragPostProcessingEnabled}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Top-K After</div>
            <input
              className="field"
              type="number"
              min={1}
              max={50}
              value={ragTopKAfter}
              onChange={(e) => setRagTopKAfter(e.target.value)}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Similarity Threshold</div>
            <input
              className="field"
              type="number"
              min={0}
              max={2}
              step="0.01"
              value={ragSimilarityThreshold}
              onChange={(e) => setRagSimilarityThreshold(e.target.value)}
              disabled={!ragPostProcessingEnabled}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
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
