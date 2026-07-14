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

function hasRagTool(tools) {
  return (Array.isArray(tools) ? tools : []).some((tool) =>
    String(tool?.serverName || "").trim() === "system-rag"
    && String(tool?.toolName || "").trim() === "rag_search"
  );
}

function looksLikeExplicitWebRequest(text) {
  const value = String(text || "").trim().toLowerCase();
  if (!value) return false;
  return (
    /https?:\/\//i.test(value)
    || /\b(url|website|site|web)\b/i.test(value)
    || /\bинтернет\b/i.test(value)
    || /\bв интернете\b/i.test(value)
    || /\bна сайте\b/i.test(value)
  );
}

function looksLikeRagFirstIntent(text) {
  const value = String(text || "").trim().toLowerCase();
  if (!value) return false;
  return (
    /\b(найди|найти|посмотри|смотри|проверь|проверить|поищи|поиск|search|find|look|check|inspect|show)\b/i.test(value)
    || /\b(где|что в файле|что в проекте|по проекту|по коду|в коде|в проекте|в документации)\b/i.test(value)
  );
}

function shouldForceRagFirst(taskText, tools) {
  const options = arguments[2] || {};
  if (!hasRagTool(tools)) return false;
  if (options.alwaysUseForChat === true) return true;
  if (!looksLikeRagFirstIntent(taskText)) return false;
  return !looksLikeExplicitWebRequest(taskText);
}

// ---------------------------------------------------------------------------
// OpenAI Responses API
// ---------------------------------------------------------------------------

const API_BASE_URL = process.env.API_BASE_URL || "http://api:4000/api";
const { internalApiHeaders } = require("./internal-api");
const { requestOllamaChat } = require("./ollama-client");

async function callOpenAI(apiKey, { model, provider = "openai", baseUrl, instructions, messages, maxOutputTokens, generation = {}, _logCtx }) {
  const t0 = Date.now();
  if (provider === "ollama") {
    const result = await requestOllamaChat({ baseUrl, model, instructions, input: messages, maxOutputTokens, generation });
    if (_logCtx) {
      fetch(`${API_BASE_URL}/prompt-logs`, {
        method: "POST",
        headers: internalApiHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          projectId: _logCtx.projectId || "",
          runId: _logCtx.runId || undefined,
          branchId: _logCtx.branchId || undefined,
          chatId: _logCtx.chatId || undefined,
          step: _logCtx.step || "agent_loop",
          model,
          systemPrompt: instructions || undefined,
          messagesJson: Array.isArray(messages) ? messages : [],
          response: result.text,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          durationMs: Date.now() - t0,
        }),
      }).catch(() => {});
    }
    return result.text;
  }
  const response = await fetch(`${String(baseUrl || OPENAI_BASE_URL).replace(/\/$/, "")}/responses`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      instructions,
      input: messages,
      max_output_tokens: maxOutputTokens,
      ...(Number.isFinite(Number(generation.temperature)) ? { temperature: Number(generation.temperature) } : {}),
      ...(Number.isFinite(Number(generation.topP)) ? { top_p: Number(generation.topP) } : {}),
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

  if (_logCtx) {
    fetch(`${API_BASE_URL}/prompt-logs`, {
      method: "POST",
      headers: internalApiHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        projectId: _logCtx.projectId || "",
        runId: _logCtx.runId || undefined,
        branchId: _logCtx.branchId || undefined,
        chatId: _logCtx.chatId || undefined,
        step: _logCtx.step || "agent_loop",
        model,
        systemPrompt: instructions || undefined,
        messagesJson: Array.isArray(messages) ? messages : [],
        response: text || undefined,
        inputTokens: payload.usage?.input_tokens,
        outputTokens: payload.usage?.output_tokens,
        durationMs: Date.now() - t0,
      }),
    }).catch(() => {});
  }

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

async function buildReasoning(apiKey, {
  model,
  provider,
  baseUrl,
  generation,
  instructions,
  taskText,
  toolCatalogText,
  maxOutputTokens,
  _logCtx,
  forceRagFirst = false,
}) {
  const reasoningPrompt = [
    "You are an agent that completes tasks by calling tools one at a time.",
    "",
    "TASK:",
    taskText,
    "",
    "AVAILABLE TOOLS:",
    toolCatalogText,
    "",
    "CRITICAL RULE: You are an executor, not an advisor. NEVER describe how to call an API, never tell the user to run commands, never explain what tools could be used.",
    "If the task requires information (a list of servers, containers, files, etc.), you MUST call the appropriate tool to get that data. Always act, never instruct.",
    ...(forceRagFirst
      ? [
          "MANDATORY for this task: first call server=system-rag tool=rag_search before any other lookup or analysis step.",
          "Only after inspecting rag_search results may you continue with filesystem, other MCP tools, or web tools.",
        ]
      : []),
    "",
    "INSTRUCTIONS: Think step by step. Output a REASONING block that covers:",
    "1. What the task requires (all output files, content to fetch, etc.)",
    "2. Which tools you will call and in what order",
    "3. What arguments each tool needs (include real values from the task text)",
    "4. What success looks like — when you will declare TASK_COMPLETE",
    "",
    "Be specific about tool names and arguments. Do NOT call any tools yet — just plan.",
  ].join("\n");

  const text = await callOpenAI(apiKey, {
    model,
    provider,
    baseUrl,
    generation,
    instructions,
    messages: [userMsg(reasoningPrompt)],
    maxOutputTokens: Math.min(maxOutputTokens, 1024),
    _logCtx: _logCtx ? { ..._logCtx, step: "agent_loop_reasoning" } : undefined,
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
  provider = "openai",
  apiKey,
  baseUrl,
  generation = {},
  instructions,
  inputMessages,
  project,
  allowedTools = null,
  maxIterations = DEFAULT_MAX_ITERATIONS,
  maxOutputTokens = 4096,
  _logCtx,
  onActivity = null,
}) {
  const emit = (msg) => { if (typeof onActivity === "function") onActivity(msg); };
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
  const ragPreferences = (((project || {}).projectMemory || {}).preferencesJson || {}).ragSearch || {};
  const forceRagFirst = shouldForceRagFirst(taskText, tools, {
    alwaysUseForChat: ragPreferences.alwaysUseForChat === true,
  });

  // ── Turn 1: Reasoning ────────────────────────────────────────────────────
  emit("⚙ Планирую шаги выполнения...");
  const reasoningText = await buildReasoning(apiKey, {
    model, provider, baseUrl, generation, instructions, taskText, toolCatalogText, maxOutputTokens, _logCtx, forceRagFirst,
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
      ...(forceRagFirst
        ? [
            "  • FIRST lookup step for this task MUST be server=system-rag tool=rag_search.",
            "  • Only after a rag_search result may you use other lookup tools or produce the final analysis.",
          ]
        : []),
    ].join("\n")),
  ];

  // ── Execution loop ────────────────────────────────────────────────────────
  const toolCallLog = [];
  let iterationsUsed = 0;
  let noToolCallStreak = 0;
  let finalText = "";
  let exitReason = null; // null = success (TASK_COMPLETE), string = failure reason

  for (let i = 0; i < maxIterations; i++) {
    iterationsUsed++;

    const text = await callOpenAI(apiKey, { model, provider, baseUrl, generation, instructions, messages, maxOutputTokens, _logCtx: _logCtx ? { ..._logCtx, step: `agent_loop_execute_${i + 1}` } : undefined });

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
        exitReason = exitCheck.reason;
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

    emit(`⚙ [${i + 1}/${maxIterations}] ${toolCall.tool}...`);

    // Execute tool
    let resultText;
    let ok = true;
    try {
      const outcome = await callToolForProject(project, toolCall.server, toolCall.tool, toolCall.args, {
        runId: _logCtx?.runId,
        branchId: _logCtx?.branchId,
        chatId: _logCtx?.chatId,
      });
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
      // Pass the full tool result back to the model so it can reason over
      // complete JSON responses instead of lossy previews.
      String(resultText || ""),
      "",
      ok
        ? "Continue with the next step, or output TASK_COMPLETE if all required outputs are done."
        : "This step failed. Try an alternative approach or skip if not critical. Continue.",
    ].join("\n");
    messages.push(userMsg(resultBlock));

    // Check exit conditions
    const exitCheck = shouldExit({ toolCallLog, noToolCallStreak, maxIterations, iterationsUsed });
    if (exitCheck.exit) {
      exitReason = exitCheck.reason;
      console.log("[agent_loop] exit: %s", exitCheck.reason);
      break;
    }
  }

  // ── Build failure summary if loop did not complete successfully ───────────
  let failureSummary = null;
  if (exitReason) {
    const failedCalls = toolCallLog.filter((t) => !t.ok);
    const lastError = failedCalls.length
      ? `${failedCalls[failedCalls.length - 1].server}/${failedCalls[failedCalls.length - 1].tool}: ${String(failedCalls[failedCalls.length - 1].result || "").slice(0, 300)}`
      : null;

    const reasonMessages = {
      stuck_on_error: "Агент застрял на повторяющейся ошибке инструмента и не смог продолжить.",
      max_iterations: `Агент исчерпал лимит итераций (${maxIterations}) и не завершил задачу.`,
      no_tool_call_streak: "Агент остановился без вызова инструментов и без подтверждения завершения задачи.",
    };

    failureSummary = [
      `Задача не выполнена: ${reasonMessages[exitReason] || exitReason}`,
      lastError ? `Последняя ошибка: ${lastError}` : null,
      toolCallLog.length
        ? `Выполнено шагов: ${toolCallLog.length} (успешных: ${toolCallLog.filter((t) => t.ok).length}, ошибок: ${failedCalls.length})`
        : "Ни один шаг не был выполнен.",
    ].filter(Boolean).join("\n");

    console.log("[agent_loop] failure summary: %s", failureSummary);
  }

  return {
    finalText: exitReason ? (failureSummary || finalText) : finalText,
    succeeded: !exitReason,
    exitReason,
    failureSummary,
    iterations: iterationsUsed,
    toolCallLog,
    messages,
  };
}

module.exports = { runAgentLoop };
