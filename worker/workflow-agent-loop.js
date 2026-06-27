/**
 * Agent Loop — Conversational multi-turn architecture.
 *
 * Turn structure:
 *   1. [user]      TASK + tool catalog
 *   2. [assistant] REASONING block — model thinks step by step
 *   3. [user]      "Now execute step 1"
 *   4. [assistant] TOOL_CALL block
 *   5. [user]      TOOL_RESULT block
 *   6. [assistant] TOOL_CALL or TASK_COMPLETE
 *   ... repeat 4-6 until exit
 *
 * Exit conditions (any one):
 *   - Model outputs TASK_COMPLETE
 *   - All planned steps have a result (success or retried)
 *   - Max iterations reached
 *   - Two consecutive errors on the same tool+args (stuck)
 *   - Model outputs no TOOL_CALL for two consecutive turns
 */

const { listToolsForProject, callToolForProject } = require("./mcp-runtime");

const DEFAULT_MAX_ITERATIONS = 8;
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";

// ---------------------------------------------------------------------------
// Tool catalog helpers
// ---------------------------------------------------------------------------

function filterTools(toolCatalog, allowedTools) {
  const allowed = Array.isArray(allowedTools) && allowedTools.length ? new Set(allowedTools) : null;
  return toolCatalog
    .filter((t) => t.toolName !== "__connection_error__")
    .filter((t) => t.serverName !== "system-summary")
    .filter((t) => !allowed || allowed.has(t.toolName) || allowed.has(`${t.serverName}/${t.toolName}`))
    .filter((t) => t.allowWriteTools || t.annotations?.readOnlyHint !== false);
}

function buildToolCatalogText(tools) {
  return tools.map((t) => {
    const schema = t.inputSchema || {};
    const props = schema.properties || {};
    const required = schema.required || [];
    const params = Object.entries(props).map(([k, v]) => {
      const req = required.includes(k) ? " (required)" : " (optional)";
      const desc = v.description || v.type || "";
      return `    - ${k}${req}: ${desc}`;
    }).join("\n");
    return [
      `server=${t.serverName}  tool=${t.toolName}`,
      `  ${(t.description || "").slice(0, 200)}`,
      params || "  (no parameters)",
    ].join("\n");
  }).join("\n\n");
}

// ---------------------------------------------------------------------------
// OpenAI Responses API
// ---------------------------------------------------------------------------

async function callOpenAI(apiKey, { model, instructions, messages, maxOutputTokens }) {
  const response = await fetch(`${OPENAI_BASE_URL}/responses`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      instructions,
      input: messages,
      max_output_tokens: maxOutputTokens,
    }),
  });
  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`OpenAI API ${response.status}: ${errText.slice(0, 300)}`);
  }
  const payload = await response.json();
  const text = (
    payload.output_text ||
    (payload.output || [])
      .flatMap((item) => item.content || [])
      .filter((p) => p.type === "output_text")
      .map((p) => p.text || "")
      .join("\n")
  ).trim();
  return text;
}

// ---------------------------------------------------------------------------
// Message helpers
// ---------------------------------------------------------------------------

function userMsg(text) {
  return { role: "user", content: [{ type: "input_text", text }] };
}

function assistantMsg(text) {
  return { role: "assistant", content: [{ type: "output_text", text }] };
}

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

function parseToolCall(text) {
  const match = text.match(/TOOL_CALL\s*([\s\S]*?)\s*END_TOOL_CALL/);
  if (!match) return null;
  const block = match[1];
  const server = (block.match(/server:\s*(.+)/) || [])[1]?.trim();
  const tool   = (block.match(/tool:\s*(.+)/) || [])[1]?.trim();
  const argsMatch = block.match(/args_json:\s*(\{[\s\S]*?\})(?:\s*(?:reason:|END_TOOL_CALL)|$)/);
  let args = {};
  if (argsMatch) {
    try { args = JSON.parse(argsMatch[1]); } catch { args = {}; }
  }
  if (!server || !tool) return null;
  return { server, tool, args };
}

function parseTaskComplete(text) {
  return /TASK_COMPLETE/i.test(text);
}

// ---------------------------------------------------------------------------
// Reasoning phase — model thinks step by step before acting
// ---------------------------------------------------------------------------

async function buildReasoning(apiKey, { model, instructions, taskText, toolCatalogText, maxOutputTokens }) {
  const reasoningPrompt = [
    "You are an agent that completes tasks by calling tools one at a time.",
    "",
    "TASK:",
    taskText,
    "",
    "AVAILABLE TOOLS:",
    toolCatalogText,
    "",
    "INSTRUCTIONS: Think step by step. Output a REASONING block that covers:",
    "1. What the task requires (all output files, content to fetch, etc.)",
    "2. Which tools you will call and in what order",
    "3. What arguments each tool needs (include real values from the task text)",
    "4. What success looks like — when you will declare TASK_COMPLETE",
    "",
    "Be specific about file names and content. Do NOT call any tools yet.",
  ].join("\n");

  const text = await callOpenAI(apiKey, {
    model,
    instructions,
    messages: [userMsg(reasoningPrompt)],
    maxOutputTokens: Math.min(maxOutputTokens, 1024),
  });
  console.log("[agent_loop] reasoning:\n%s", text.slice(0, 500));
  return text;
}

// ---------------------------------------------------------------------------
// Exit condition checker
// ---------------------------------------------------------------------------

function shouldExit({ toolCallLog, noToolCallStreak, maxIterations, iterationsUsed }) {
  // Two consecutive no-tool-call turns
  if (noToolCallStreak >= 2) return { exit: true, reason: "no_tool_call_streak" };
  // Max iterations
  if (iterationsUsed >= maxIterations) return { exit: true, reason: "max_iterations" };
  // Two consecutive identical failures (stuck)
  if (toolCallLog.length >= 2) {
    const last2 = toolCallLog.slice(-2);
    if (
      !last2[0].ok && !last2[1].ok &&
      last2[0].server === last2[1].server &&
      last2[0].tool === last2[1].tool
    ) return { exit: true, reason: "stuck_on_error" };
  }
  return { exit: false };
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------

async function runAgentLoop({
  model,
  apiKey,
  instructions,
  inputMessages,
  project,
  allowedTools = null,
  maxIterations = DEFAULT_MAX_ITERATIONS,
  maxOutputTokens = 4096,
}) {
  // Build tool catalog
  const toolCatalog = await listToolsForProject(project);
  const tools = filterTools(toolCatalog, allowedTools);
  const toolCatalogText = buildToolCatalogText(tools);
  console.log("[agent_loop] tools: %s", tools.map((t) => `${t.serverName}/${t.toolName}`).join(", "));

  // Extract task text
  const taskText = inputMessages
    .filter((m) => m.role === "user")
    .map((m) => Array.isArray(m.content)
      ? m.content.map((c) => c.text || "").join(" ")
      : String(m.content || ""))
    .join("\n")
    .trim() || "Execute the task.";

  // ── Turn 1: Reasoning ────────────────────────────────────────────────────
  const reasoningText = await buildReasoning(apiKey, {
    model, instructions, taskText, toolCatalogText, maxOutputTokens,
  });

  // Build the conversation — accumulates across all turns
  const messages = [
    userMsg([
      "TASK:",
      taskText,
      "",
      "AVAILABLE TOOLS:",
      toolCatalogText,
    ].join("\n")),
    assistantMsg(reasoningText),
    userMsg([
      "Good. Now execute your plan one tool at a time.",
      "",
      "For each step output EXACTLY:",
      "TOOL_CALL",
      "server: <exact server name>",
      "tool: <exact tool name>",
      "args_json: {\"param\": \"value\"}",
      "reason: <why this step>",
      "END_TOOL_CALL",
      "",
      "When ALL required outputs are created, output: TASK_COMPLETE",
      "",
      "Rules:",
      "  • Use ONLY server/tool names from the catalog above.",
      "  • Fill args_json with REAL values — never use placeholders.",
      "  • For file writes use server=filesystem tool=write_file.",
      "  • Do NOT repeat a failed tool with the same args.",
      "  • Call one tool per response.",
    ].join("\n")),
  ];

  // ── Execution loop ────────────────────────────────────────────────────────
  const toolCallLog = [];
  let iterationsUsed = 0;
  let noToolCallStreak = 0;
  let finalText = "";

  for (let i = 0; i < maxIterations; i++) {
    iterationsUsed++;

    const text = await callOpenAI(apiKey, { model, instructions, messages, maxOutputTokens });

    // Add assistant turn to history
    messages.push(assistantMsg(text));

    // Check TASK_COMPLETE
    if (parseTaskComplete(text)) {
      finalText = text.replace(/TASK_COMPLETE/gi, "").trim();
      console.log("[agent_loop] TASK_COMPLETE at iteration %d", i + 1);
      break;
    }

    // Parse tool call
    const toolCall = parseToolCall(text);
    if (!toolCall) {
      noToolCallStreak++;
      console.log("[agent_loop] no tool call at iteration %d (streak=%d)", i + 1, noToolCallStreak);
      finalText = text;
      const exitCheck = shouldExit({ toolCallLog, noToolCallStreak, maxIterations, iterationsUsed });
      if (exitCheck.exit) {
        console.log("[agent_loop] exit: %s", exitCheck.reason);
        break;
      }
      // Nudge the model
      messages.push(userMsg("Continue. Call the next tool or output TASK_COMPLETE if done."));
      continue;
    }

    noToolCallStreak = 0;
    console.log("[agent_loop] iteration=%d server=%s tool=%s args=%s",
      i + 1, toolCall.server, toolCall.tool, JSON.stringify(toolCall.args).slice(0, 150));

    // Execute tool
    let resultText;
    let ok = true;
    try {
      const outcome = await callToolForProject(project, toolCall.server, toolCall.tool, toolCall.args);
      resultText = outcome.resultSummary || JSON.stringify(outcome);
      ok = !outcome.result?.isError;
    } catch (err) {
      ok = false;
      resultText = `Error: ${err.message}`;
    }

    toolCallLog.push({ iteration: i + 1, server: toolCall.server, tool: toolCall.tool, args: toolCall.args, ok, result: resultText });
    console.log("[agent_loop] iteration=%d %s/%s ok=%s result=%s",
      i + 1, toolCall.server, toolCall.tool, ok, resultText.slice(0, 120));

    // Add tool result as next user turn
    const resultBlock = [
      `TOOL_RESULT [${toolCall.server}/${toolCall.tool}] ${ok ? "SUCCESS" : "ERROR"}:`,
      resultText.slice(0, 3000),
      "",
      ok
        ? "Continue with the next step, or output TASK_COMPLETE if all required outputs are done."
        : "This step failed. Try an alternative approach or skip if not critical. Continue.",
    ].join("\n");
    messages.push(userMsg(resultBlock));

    // Check exit conditions
    const exitCheck = shouldExit({ toolCallLog, noToolCallStreak, maxIterations, iterationsUsed });
    if (exitCheck.exit) {
      console.log("[agent_loop] exit: %s", exitCheck.reason);
      finalText = `Loop ended: ${exitCheck.reason}`;
      break;
    }
  }

  return { finalText, iterations: iterationsUsed, toolCallLog, messages };
}

module.exports = { runAgentLoop };
