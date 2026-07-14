import { useEffect, useState } from "react";
import { useProjects } from "@/hooks/useProjects";
import { useSaveProjectSettings } from "@/hooks/useProjects";
import { useAppStore } from "@/store";

const MODELS = ["qwen2.5-coder:1.5b", "qwen/qwen3.5-9b", "gpt-5.5", "gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini", "gpt-4o", "o4-mini", "claude-opus-4-8", "claude-sonnet-4-6"];
const PROVIDERS = ["openai", "lmstudio", "ollama", "openrouter", "anthropic", "custom"];
const RERANKER_PROVIDERS = ["openai", "openrouter", "custom"];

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
  const [apiBaseUrl, setApiBaseUrl] = useState(String(apiSettings.baseUrl ?? ""));
  const [temperature, setTemperature] = useState(String(project?.defaultTemperature ?? 1));
  const [maxTokens, setMaxTokens] = useState(String(project?.defaultMaxTokens ?? 4000));
  const [systemPrompt, setSystemPrompt] = useState(String(project?.defaultSystemPrompt ?? ""));
  const [systemPromptMode, setSystemPromptMode] = useState(String(apiSettings.systemPromptMode ?? "full"));
  const [contextWindow, setContextWindow] = useState(String(apiSettings.contextWindow ?? 8192));
  const [topP, setTopP] = useState(String(apiSettings.topP ?? 0.9));
  const [topK, setTopK] = useState(String(apiSettings.topK ?? 40));
  const [repeatPenalty, setRepeatPenalty] = useState(String(apiSettings.repeatPenalty ?? 1.1));
  const [seed, setSeed] = useState(String(apiSettings.seed ?? -1));
  const fallbackPostProcessingEnabled = ragSearch.postProcessingEnabled !== false;
  const [ragSimilarityThresholdEnabled, setRagSimilarityThresholdEnabled] = useState(
    ragSearch.similarityThresholdEnabled !== false && fallbackPostProcessingEnabled,
  );
  const [ragHeuristicEnabled, setRagHeuristicEnabled] = useState(
    ragSearch.heuristicEnabled !== false && fallbackPostProcessingEnabled,
  );
  const [ragRerankerEnabled, setRagRerankerEnabled] = useState(ragSearch.rerankerEnabled === true);
  const [ragAlwaysUseForChat, setRagAlwaysUseForChat] = useState(ragSearch.alwaysUseForChat === true);
  const [ragTopKBefore, setRagTopKBefore] = useState(String(ragSearch.topKBefore ?? 20));
  const [ragTopKAfter, setRagTopKAfter] = useState(String(ragSearch.topKAfter ?? 10));
  const [ragSimilarityThreshold, setRagSimilarityThreshold] = useState(String(ragSearch.similarityThreshold ?? 0.45));
  const [ragRerankerTopN, setRagRerankerTopN] = useState(String(ragSearch.rerankerTopN ?? 10));
  const [ragRerankerMinScore, setRagRerankerMinScore] = useState(String(ragSearch.rerankerMinScore ?? 0));
  const [ragRerankerProvider, setRagRerankerProvider] = useState(String(ragSearch.rerankerProvider ?? apiSettings.provider ?? "openai"));
  const [ragRerankerModel, setRagRerankerModel] = useState(String(ragSearch.rerankerModel ?? project?.defaultModel ?? "gpt-4.1-mini"));
  const [ragRerankerBaseUrl, setRagRerankerBaseUrl] = useState(String(ragSearch.rerankerBaseUrl ?? ""));
  const [ragRerankerTimeoutMs, setRagRerankerTimeoutMs] = useState(String(ragSearch.rerankerTimeoutMs ?? 15000));

  if (!project) return <div style={{ padding: 16 }} className="hint">Проект не выбран.</div>;

  useEffect(() => {
    setModel(project.defaultModel ?? "gpt-4.1-mini");
    setProvider(String(apiSettings.provider ?? "openai"));
    setApiKey(String(apiSettings.apiKey ?? ""));
    setApiBaseUrl(String(apiSettings.baseUrl ?? ""));
    setTemperature(String(project.defaultTemperature ?? 1));
    setMaxTokens(String(project.defaultMaxTokens ?? 4000));
    setSystemPrompt(String(project.defaultSystemPrompt ?? ""));
    setSystemPromptMode(String(apiSettings.systemPromptMode ?? "full"));
    setContextWindow(String(apiSettings.contextWindow ?? 8192));
    setTopP(String(apiSettings.topP ?? 0.9));
    setTopK(String(apiSettings.topK ?? 40));
    setRepeatPenalty(String(apiSettings.repeatPenalty ?? 1.1));
    setSeed(String(apiSettings.seed ?? -1));
    setRagSimilarityThresholdEnabled(ragSearch.similarityThresholdEnabled !== false && fallbackPostProcessingEnabled);
    setRagHeuristicEnabled(ragSearch.heuristicEnabled !== false && fallbackPostProcessingEnabled);
    setRagRerankerEnabled(ragSearch.rerankerEnabled === true);
    setRagAlwaysUseForChat(ragSearch.alwaysUseForChat === true);
    setRagTopKBefore(String(ragSearch.topKBefore ?? 20));
    setRagTopKAfter(String(ragSearch.topKAfter ?? 10));
    setRagSimilarityThreshold(String(ragSearch.similarityThreshold ?? 0.45));
    setRagRerankerTopN(String(ragSearch.rerankerTopN ?? 10));
    setRagRerankerMinScore(String(ragSearch.rerankerMinScore ?? 0));
    setRagRerankerProvider(String(ragSearch.rerankerProvider ?? apiSettings.provider ?? "openai"));
    setRagRerankerModel(String(ragSearch.rerankerModel ?? project.defaultModel ?? "gpt-4.1-mini"));
    setRagRerankerBaseUrl(String(ragSearch.rerankerBaseUrl ?? ""));
    setRagRerankerTimeoutMs(String(ragSearch.rerankerTimeoutMs ?? 15000));
  }, [
    project.id,
    project.defaultModel,
    project.defaultTemperature,
    project.defaultMaxTokens,
    project.defaultSystemPrompt,
    apiSettings.provider,
    apiSettings.apiKey,
    apiSettings.baseUrl,
    apiSettings.contextWindow,
    apiSettings.topP,
    apiSettings.topK,
    apiSettings.repeatPenalty,
    apiSettings.seed,
    apiSettings.systemPromptMode,
    ragSearch.postProcessingEnabled,
    ragSearch.similarityThresholdEnabled,
    ragSearch.heuristicEnabled,
    ragSearch.rerankerEnabled,
    ragSearch.alwaysUseForChat,
    ragSearch.topKBefore,
    ragSearch.topKAfter,
    ragSearch.similarityThreshold,
    ragSearch.rerankerTopN,
    ragSearch.rerankerMinScore,
    ragSearch.rerankerProvider,
    ragSearch.rerankerModel,
    ragSearch.rerankerBaseUrl,
    ragSearch.rerankerTimeoutMs,
    fallbackPostProcessingEnabled,
  ]);

  const save = async () => {
    await saveSettings({
      defaultModel: model,
      apiProvider: provider,
      apiKey,
      apiBaseUrl,
      defaultTemperature: Number(temperature),
      defaultMaxTokens: Number(maxTokens),
      defaultSystemPrompt: systemPrompt,
      systemPromptMode,
      contextWindow: Number(contextWindow),
      topP: Number(topP),
      topK: Number(topK),
      repeatPenalty: Number(repeatPenalty),
      seed: Number(seed),
      ragPostProcessingEnabled: ragSimilarityThresholdEnabled || ragHeuristicEnabled || ragRerankerEnabled,
      ragSimilarityThresholdEnabled,
      ragHeuristicEnabled,
      ragRerankerEnabled,
      ragAlwaysUseForChat,
      ragTopKBefore: Number(ragTopKBefore),
      ragTopKAfter: Number(ragTopKAfter),
      ragSimilarityThreshold: Number(ragSimilarityThreshold),
      ragRerankerTopN: Number(ragRerankerTopN),
      ragRerankerMinScore: Number(ragRerankerMinScore),
      ragRerankerProvider,
      ragRerankerModel,
      ragRerankerBaseUrl,
      ragRerankerTimeoutMs: Number(ragRerankerTimeoutMs),
    });
    closeSlidePanel();
  };

  const changeProvider = (nextProvider: string) => {
    setProvider(nextProvider);
    if (nextProvider === "ollama") {
      setModel("qwen2.5-coder:1.5b");
      setApiBaseUrl("http://192.168.1.62:11434/api/");
      setApiKey("");
      setSystemPromptMode("compact");
    } else if (nextProvider === "lmstudio") {
      setModel("qwen/qwen3.5-9b");
      setApiBaseUrl("http://host.docker.internal:1234/v1");
      setApiKey("");
    }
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
            <select className="select" value={provider} onChange={(e) => changeProvider(e.target.value)} style={{ width: "100%" }}>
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
              placeholder={provider === "lmstudio" || provider === "ollama" ? "Необязательно" : "sk-..."}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>API Base URL</div>
            <input
              className="field"
              value={apiBaseUrl}
              onChange={(e) => setApiBaseUrl(e.target.value)}
              placeholder={provider === "lmstudio" ? "http://host.docker.internal:1234/v1" : provider === "ollama" ? "http://192.168.1.62:11434/api/" : "https://api.openai.com/v1"}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
            {provider === "lmstudio" && (
              <div className="hint" style={{ marginTop: 5 }}>
                Для worker в Docker используйте host.docker.internal. API key можно оставить пустым.
              </div>
            )}
            {provider === "ollama" && (
              <div className="hint" style={{ marginTop: 5 }}>
                Можно указывать адрес с `/api/` или `/v1`. Worker автоматически выберет нужный интерфейс Ollama. API key не требуется.
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mini-card">
        <div className="item-title">System Prompt</div>
        <div className="hint" style={{ marginTop: 5 }}>
          Compact подходит для небольших локальных моделей и Direct Q&amp;A. Full добавляет task state, workflow и каталог инструментов.
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
          <label className="section-title">Prompt mode
            <select
              className="select"
              value={systemPromptMode}
              onChange={(e) => setSystemPromptMode(e.target.value)}
              style={{ width: "100%", marginTop: 4 }}
            >
              <option value="compact">Compact — простой вопрос/ответ</option>
              <option value="full">Full — workflow и agent state</option>
            </select>
          </label>
          <label className="section-title">Project system prompt
            <textarea
              className="field"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Ты полезный ассистент проекта. Отвечай кратко и выполняй запрос пользователя напрямую."
              rows={7}
              maxLength={12000}
              style={{ width: "100%", boxSizing: "border-box", marginTop: 4, resize: "vertical" }}
            />
          </label>
          <div className="hint">{systemPrompt.length} / 12000 символов</div>
        </div>
      </div>

      <div className="mini-card">
        <div className="item-title">Generation Parameters</div>
        <div className="hint" style={{ marginTop: 5 }}>Параметры применяются ко всем ответам модели в этом проекте.</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10 }}>
          <label className="section-title">Context window
            <input className="field" type="number" min={512} max={131072} value={contextWindow} onChange={(e) => setContextWindow(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} />
          </label>
          <label className="section-title">Max output tokens
            <input className="field" type="number" min={16} max={131072} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} />
          </label>
          <label className="section-title">Temperature
            <input className="field" type="number" min={0} max={2} step={0.05} value={temperature} onChange={(e) => setTemperature(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} />
          </label>
          <label className="section-title">Top P
            <input className="field" type="number" min={0} max={1} step={0.05} value={topP} onChange={(e) => setTopP(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} />
          </label>
          <label className="section-title">Top K
            <input className="field" type="number" min={0} max={200} value={topK} onChange={(e) => setTopK(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} />
          </label>
          <label className="section-title">Repeat penalty
            <input className="field" type="number" min={0} max={2} step={0.05} value={repeatPenalty} onChange={(e) => setRepeatPenalty(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} />
          </label>
          <label className="section-title">Seed (-1 = random)
            <input className="field" type="number" min={-1} value={seed} onChange={(e) => setSeed(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} />
          </label>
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
              checked={ragSimilarityThresholdEnabled}
              onChange={(e) => setRagSimilarityThresholdEnabled(e.target.checked)}
            />
            <span className="section-title" style={{ margin: 0 }}>Use Similarity Threshold</span>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={ragHeuristicEnabled}
              onChange={(e) => setRagHeuristicEnabled(e.target.checked)}
            />
            <span className="section-title" style={{ margin: 0 }}>Use Heuristic Filter</span>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={ragRerankerEnabled}
              onChange={(e) => setRagRerankerEnabled(e.target.checked)}
            />
            <span className="section-title" style={{ margin: 0 }}>Use Reranker Model</span>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={ragAlwaysUseForChat}
              onChange={(e) => setRagAlwaysUseForChat(e.target.checked)}
            />
            <span className="section-title" style={{ margin: 0 }}>Always Use RAG First In Chat</span>
          </label>
          <div className="hint" style={{ marginTop: -4 }}>
            Для этого проекта можно принудительно запускать `rag_search` перед каждым chat turn. Threshold и heuristic уже работают. Reranker использует отдельный provider/model config и fallback, если внешний вызов недоступен.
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
              disabled={!ragSimilarityThresholdEnabled && !ragHeuristicEnabled && !ragRerankerEnabled}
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
              disabled={!ragSimilarityThresholdEnabled}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Reranker Top-N</div>
            <input
              className="field"
              type="number"
              min={1}
              max={100}
              value={ragRerankerTopN}
              onChange={(e) => setRagRerankerTopN(e.target.value)}
              disabled={!ragRerankerEnabled}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Reranker Min Score</div>
            <input
              className="field"
              type="number"
              min={0}
              max={1}
              step="0.01"
              value={ragRerankerMinScore}
              onChange={(e) => setRagRerankerMinScore(e.target.value)}
              disabled={!ragRerankerEnabled}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Reranker Provider</div>
            <select
              className="select"
              value={ragRerankerProvider}
              onChange={(e) => setRagRerankerProvider(e.target.value)}
              disabled={!ragRerankerEnabled}
              style={{ width: "100%" }}
            >
              {RERANKER_PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Reranker Model</div>
            <input
              className="field"
              list="project-model-options"
              value={ragRerankerModel}
              onChange={(e) => setRagRerankerModel(e.target.value)}
              placeholder="gpt-4.1-mini"
              disabled={!ragRerankerEnabled}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Reranker Base URL</div>
            <input
              className="field"
              value={ragRerankerBaseUrl}
              onChange={(e) => setRagRerankerBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
              disabled={!ragRerankerEnabled}
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>Reranker Timeout (ms)</div>
            <input
              className="field"
              type="number"
              min={1000}
              max={120000}
              step="1000"
              value={ragRerankerTimeoutMs}
              onChange={(e) => setRagRerankerTimeoutMs(e.target.value)}
              disabled={!ragRerankerEnabled}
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
