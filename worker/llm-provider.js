const OPENAI_COMPATIBLE_PROVIDERS = new Set(["openai", "lmstudio"]);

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
    : process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";

  return {
    provider,
    apiKey: String(apiSettings.apiKey || (provider === "lmstudio" ? "lm-studio" : "")).trim(),
    baseUrl: configuredBaseUrl || normalizeBaseUrl(defaultBaseUrl),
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
