function nativeOllamaBaseUrl(baseUrl) {
  const normalized = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (/\/api$/i.test(normalized)) return normalized;
  if (/\/v1$/i.test(normalized)) return normalized.replace(/\/v1$/i, "/api");
  return `${normalized}/api`;
}

function contentText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => String(part?.text || part?.content || "")).filter(Boolean).join("\n");
}

function normalizeMessages(input, instructions) {
  const messages = [];
  if (String(instructions || "").trim()) {
    messages.push({ role: "system", content: String(instructions).trim() });
  }
  for (const item of Array.isArray(input) ? input : [input]) {
    if (!item) continue;
    if (typeof item === "string") {
      messages.push({ role: "user", content: item });
      continue;
    }
    const role = ["system", "assistant", "user"].includes(item.role) ? item.role : "user";
    const content = contentText(item.content ?? item.contentText ?? item.text);
    if (content) messages.push({ role, content });
  }
  return messages;
}

async function requestOllamaChat({ baseUrl, model, instructions, input, maxOutputTokens, generation = {}, format }) {
  const options = {
    temperature: Number(generation.temperature ?? 1),
    num_ctx: Number(generation.contextWindow ?? 8192),
    num_predict: Number(maxOutputTokens || generation.maxTokens || 4000),
    top_p: Number(generation.topP ?? 0.9),
    top_k: Number(generation.topK ?? 40),
    repeat_penalty: Number(generation.repeatPenalty ?? 1.1),
  };
  if (Number(generation.seed) >= 0) options.seed = Number(generation.seed);

  const response = await fetch(`${nativeOllamaBaseUrl(baseUrl)}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: normalizeMessages(input, instructions),
      stream: false,
      options,
      ...(format ? { format } : {}),
    }),
  });
  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`Ollama request failed with ${response.status}: ${errorText.slice(0, 500)}`);
  }
  const payload = await response.json();
  const text = String(payload?.message?.content || payload?.response || "").trim();
  if (!text) throw new Error("Ollama returned an empty response");
  return {
    text,
    payload,
    usage: {
      inputTokens: payload.prompt_eval_count,
      outputTokens: payload.eval_count,
      totalDurationMs: Number(payload.total_duration || 0) / 1_000_000,
      promptDurationMs: Number(payload.prompt_eval_duration || 0) / 1_000_000,
      generationDurationMs: Number(payload.eval_duration || 0) / 1_000_000,
    },
  };
}

module.exports = { nativeOllamaBaseUrl, requestOllamaChat };
