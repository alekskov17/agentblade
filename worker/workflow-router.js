/**
 * LLM Router — asks the model to pick one route from a list of options.
 * The model receives the conversation context + route descriptions and
 * returns a JSON object { route: "<edgeKey>" }.
 */

const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
const API_BASE_URL = process.env.API_BASE_URL || "http://api:4000/api";
const { internalApiHeaders } = require("./internal-api");
const { requestOllamaChat } = require("./ollama-client");

/**
 * @param {object} opts
 * @param {string} opts.model
 * @param {string} opts.apiKey
 * @param {string} opts.prompt         - Extra instruction for the router
 * @param {Array}  opts.routes         - [{ edgeKey, label, description }]
 * @param {Array}  opts.inputMessages  - Conversation history (OpenAI input format)
 * @returns {{ chosenEdgeKey: string, reasoning: string }}
 */
async function runLlmRouter({ model, provider = "openai", apiKey, baseUrl, generation = {}, prompt, routes, inputMessages, _logCtx }) {
  if (!routes || !routes.length) {
    throw new Error("llm_router: at least one route must be defined");
  }

  const routeLines = routes
    .map((r, i) => `${i + 1}. edgeKey: "${r.edgeKey}" — ${r.label}: ${r.description || ""}`)
    .join("\n");

  const validKeys = routes.map((r) => `"${r.edgeKey}"`).join(", ");

  const instructions = [
    "You are a routing agent. Your ONLY job is to decide which execution path to take.",
    "Read the conversation and choose exactly ONE route from the list below.",
    "",
    prompt ? `Routing guidance: ${prompt}` : "",
    "",
    "Available routes:",
    routeLines,
    "",
    `Respond ONLY with valid JSON: { "route": <edgeKey>, "reasoning": "<one sentence why>" }`,
    `Valid edgeKey values: ${validKeys}`,
    "Do not add any text outside the JSON object.",
  ].filter((l) => l !== undefined).join("\n");

  const t0 = Date.now();
  const maxOutputTokens = provider === "lmstudio" || provider === "ollama" ? 512 : 256;
  let payload;
  let rawText;
  let inputTokens;
  let outputTokens;
  if (provider === "ollama") {
    const result = await requestOllamaChat({
      baseUrl,
      model,
      instructions,
      input: inputMessages,
      maxOutputTokens,
      generation,
      format: "json",
    });
    payload = result.payload;
    rawText = result.text;
    inputTokens = result.usage.inputTokens;
    outputTokens = result.usage.outputTokens;
  } else {
    const response = await fetch(`${String(baseUrl || OPENAI_BASE_URL).replace(/\/$/, "")}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      instructions,
      input: inputMessages,
      max_output_tokens: maxOutputTokens,
      ...(Number.isFinite(Number(generation.temperature)) ? { temperature: Number(generation.temperature) } : {}),
      ...(Number.isFinite(Number(generation.topP)) ? { top_p: Number(generation.topP) } : {}),
    }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`Router API error ${response.status}: ${errText.slice(0, 300)}`);
    }

    payload = await response.json();
    rawText = (
      payload.output_text
      || payload.output
        ?.flatMap((item) => item.content || [])
        ?.filter((p) => p.type === "output_text")
        ?.map((p) => p.text)
        ?.join("")
      || ""
    ).trim();
    inputTokens = payload.usage?.input_tokens;
    outputTokens = payload.usage?.output_tokens;
  }
  const t1 = Date.now();

  // Parse JSON — try strict first, then extract from text
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const match = rawText.match(/\{[^}]+\}/s);
    if (match) {
      try { parsed = JSON.parse(match[0]); } catch { parsed = null; }
    }
  }

  const chosenEdgeKey = String(parsed?.route || "").trim();
  const reasoning = String(parsed?.reasoning || "").trim();

  // Fire-and-forget prompt log
  if (_logCtx) {
    fetch(`${API_BASE_URL}/prompt-logs`, {
      method: "POST",
      headers: internalApiHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        projectId: _logCtx.projectId || "",
        runId: _logCtx.runId || undefined,
        branchId: _logCtx.branchId || undefined,
        chatId: _logCtx.chatId || undefined,
        step: _logCtx.step || "llm_router",
        model,
        systemPrompt: instructions,
        messagesJson: Array.isArray(inputMessages) ? inputMessages : [],
        response: rawText || undefined,
        inputTokens,
        outputTokens,
        durationMs: t1 - t0,
      }),
    }).catch(() => {});
  }

  const validEdgeKeys = new Set(routes.map((r) => r.edgeKey));
  if (!chosenEdgeKey || !validEdgeKeys.has(chosenEdgeKey)) {
    // Fallback to first route
    console.warn(
      "[llm_router] model returned invalid route %j, falling back to first route %s",
      chosenEdgeKey,
      routes[0].edgeKey
    );
    return { chosenEdgeKey: routes[0].edgeKey, reasoning: "fallback: invalid model output" };
  }

  console.log("[llm_router] chose route=%s reasoning=%s", chosenEdgeKey, reasoning);
  return { chosenEdgeKey, reasoning };
}

module.exports = { runLlmRouter };
