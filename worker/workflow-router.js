/**
 * LLM Router — asks the model to pick one route from a list of options.
 * The model receives the conversation context + route descriptions and
 * returns a JSON object { route: "<edgeKey>" }.
 */

const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";

/**
 * @param {object} opts
 * @param {string} opts.model
 * @param {string} opts.apiKey
 * @param {string} opts.prompt         - Extra instruction for the router
 * @param {Array}  opts.routes         - [{ edgeKey, label, description }]
 * @param {Array}  opts.inputMessages  - Conversation history (OpenAI input format)
 * @returns {{ chosenEdgeKey: string, reasoning: string }}
 */
async function runLlmRouter({ model, apiKey, prompt, routes, inputMessages }) {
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

  const response = await fetch(`${OPENAI_BASE_URL}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      instructions,
      input: inputMessages,
      max_output_tokens: 256,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Router API error ${response.status}: ${errText.slice(0, 300)}`);
  }

  const payload = await response.json();
  const rawText = (
    payload.output_text
    || payload.output
      ?.flatMap((item) => item.content || [])
      ?.filter((p) => p.type === "output_text")
      ?.map((p) => p.text)
      ?.join("")
    || ""
  ).trim();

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
