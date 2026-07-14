const OPENAI_COMPATIBLE_PROVIDERS = new Set(["openai", "lmstudio", "ollama"]);

function normalizeBaseUrl(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function resolveProjectLlmSettings(project) {
  const preferences = project?.projectMemory?.preferencesJson || {};
  const apiSettings = preferences.apiSettings || {};
  const provider = String(apiSettings.provider || "openai").trim().toLowerCase();
  const configuredBaseUrl = normalizeBaseUrl(apiSettings.baseUrl);
  const defaultBaseUrl = provider === "lmstudio"
    ? process.env.LM_STUDIO_BASE_URL || "http://host.docker.internal:1234/v1"
    : provider === "ollama"
      ? process.env.OLLAMA_LLM_BASE_URL || "http://192.168.1.62:11434/v1"
      : process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
  let baseUrl = configuredBaseUrl || normalizeBaseUrl(defaultBaseUrl);
  if (provider === "ollama") {
    baseUrl = baseUrl.replace(/\/api$/i, "/v1");
    if (!/\/(?:v1)$/i.test(baseUrl)) baseUrl = `${baseUrl}/v1`;
  }

  const numberSetting = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;

  return {
    provider,
    apiKey: String(apiSettings.apiKey || (provider === "lmstudio" ? "lm-studio" : provider === "ollama" ? "ollama" : "")).trim(),
    baseUrl,
    generation: {
      temperature: numberSetting(project?.defaultTemperature, 1),
      maxTokens: numberSetting(project?.defaultMaxTokens, 4000),
      contextWindow: numberSetting(apiSettings.contextWindow, 8192),
      topP: numberSetting(apiSettings.topP, 0.9),
      topK: numberSetting(apiSettings.topK, 40),
      repeatPenalty: numberSetting(apiSettings.repeatPenalty, 1.1),
      seed: numberSetting(apiSettings.seed, -1),
    },
  };
}

function isOpenAICompatibleProvider(provider) {
  return OPENAI_COMPATIBLE_PROVIDERS.has(String(provider || "").trim().toLowerCase());
}

module.exports = {
  isOpenAICompatibleProvider,
  normalizeBaseUrl,
  resolveProjectLlmSettings,
};
