const Redis = require("ioredis");

const intervalMs = 15000;
const redisUrl = process.env.REDIS_URL || "redis://redis:6379";
const apiBaseUrl = process.env.API_BASE_URL || "http://api:4000/api";
const runQueueName = process.env.RUN_QUEUE_NAME || "agent:runs:queue";
const openaiBaseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";

const redis = new Redis(redisUrl);

console.log("worker bootstrap started");
console.log(`redis: ${redisUrl}`);
console.log(`api: ${apiBaseUrl}`);
console.log(`openai: ${openaiBaseUrl}`);
console.log(`sandbox: ${process.env.SANDBOX_BASE_URL || "unset"}`);

async function apiGet(path) {
  const response = await fetch(`${apiBaseUrl}${path}`);
  if (!response.ok) {
    throw new Error(`GET ${path} failed with ${response.status}`);
  }
  return response.json();
}

async function apiPost(path, body) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    throw new Error(`POST ${path} failed with ${response.status}`);
  }
  return response.json();
}

async function apiPatch(path, body) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    throw new Error(`PATCH ${path} failed with ${response.status}`);
  }
  return response.json();
}

function extractApiSettings(project) {
  const preferences = project?.projectMemory?.preferencesJson || {};
  const apiSettings = preferences.apiSettings || {};
  return {
    provider: apiSettings.provider || "openai",
    apiKey: apiSettings.apiKey || ""
  };
}

function buildMemoryInstructions(projectMemory) {
  if (!projectMemory) {
    return "";
  }

  const profile = projectMemory.profileJson || {};
  const preferences = projectMemory.preferencesJson || {};
  const decisions = Array.isArray(projectMemory.projectDecisionsJson)
    ? projectMemory.projectDecisionsJson
    : [];
  const knowledge = Array.isArray(projectMemory.knowledgeJson)
    ? projectMemory.knowledgeJson
    : [];

  const blocks = [];

  if (profile.projectBrief) {
    blocks.push(`Project brief:\n${profile.projectBrief}`);
  }

  if (profile.promptNotes) {
    blocks.push(`Prompt notes:\n${profile.promptNotes}`);
  }

  if (preferences.workingRules) {
    blocks.push(`Working rules:\n${preferences.workingRules}`);
  }

  if (preferences.responseStyle) {
    blocks.push(`Response style:\n${preferences.responseStyle}`);
  }

  if (decisions.length) {
    blocks.push(`Key decisions:\n- ${decisions.join("\n- ")}`);
  }

  if (knowledge.length) {
    blocks.push(`Project knowledge:\n- ${knowledge.join("\n- ")}`);
  }

  return blocks.join("\n\n");
}

function buildInstructions(run, project) {
  const parts = [];

  if (run.systemPromptSnapshot) {
    parts.push(run.systemPromptSnapshot);
  }

  if (run.workingMemoryBlockUsed) {
    parts.push(`Working memory:\n${run.workingMemoryBlockUsed}`);
  }

  const memoryInstructions = buildMemoryInstructions(project?.projectMemory);
  if (memoryInstructions) {
    parts.push(memoryInstructions);
  }

  parts.push("Reply as the project assistant. Be concrete, helpful, and implementation-oriented.");

  return parts.filter(Boolean).join("\n\n");
}

function buildInputMessages(messages) {
  return messages
    .filter((item) => item.role === "user" || item.role === "assistant")
    .map((item) => ({
      role: item.role,
      content: item.contentText
    }));
}

async function requestOpenAIResponse({ model, apiKey, instructions, input, maxOutputTokens }) {
  const response = await fetch(`${openaiBaseUrl}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      instructions,
      input,
      max_output_tokens: maxOutputTokens || undefined
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI request failed with ${response.status}: ${errorText}`);
  }

  const payload = await response.json();
  const outputText =
    payload.output_text
    || payload.output?.flatMap((item) => item.content || [])
      ?.filter((part) => part.type === "output_text")
      ?.map((part) => part.text)
      ?.join("\n")
    || "";

  if (!outputText.trim()) {
    throw new Error("OpenAI response returned empty output_text");
  }

  return outputText.trim();
}

async function generateAssistantReply(run, messages) {
  const project = await apiGet(`/projects/${run.projectId}`);
  const { provider, apiKey } = extractApiSettings(project);

  if (provider !== "openai") {
    throw new Error(`Unsupported API provider: ${provider}. Only openai is implemented right now.`);
  }

  if (!apiKey) {
    throw new Error("Project API key is not configured.");
  }

  const input = buildInputMessages(messages);
  if (!input.length) {
    throw new Error("No user or assistant messages available for model input.");
  }

  const instructions = buildInstructions(run, project);

  return await requestOpenAIResponse({
    model: run.model || project.defaultModel || "gpt-4.1-mini",
    apiKey,
    instructions,
    input,
    maxOutputTokens: run.maxTokens || project.defaultMaxTokens || undefined
  });
}

async function processRun(runId) {
  await apiPatch(`/runs/${runId}/status`, { status: "running" });

  const run = await apiGet(`/runs/${runId}`);
  const messagesResponse = await apiGet(`/messages?branchId=${run.branchId}`);
  const messages = messagesResponse.items || [];
  const reply = await generateAssistantReply(run, messages);

  await apiPost("/messages", {
    branchId: run.branchId,
    runId: run.id,
    role: "assistant",
    kind: "message",
    contentText: reply
  });

  await apiPatch(`/runs/${runId}/status`, { status: "completed" });
}

async function loop() {
  for (;;) {
    const result = await redis.brpop(runQueueName, 0);
    const payload = result?.[1];
    if (!payload) {
      continue;
    }

    let parsed;
    try {
      parsed = JSON.parse(payload);
      console.log(`worker received job: ${payload}`);
      await processRun(parsed.runId);
      console.log(`worker completed run: ${parsed.runId}`);
    } catch (error) {
      console.error("worker job failed", error);
      if (parsed?.runId) {
        try {
          await apiPatch(`/runs/${parsed.runId}/status`, {
            status: "failed",
            errorText: error.message
          });
        } catch (patchError) {
          console.error("worker failed to patch run status", patchError);
        }
      }
    }
  }
}

setInterval(() => {
  console.log("worker heartbeat");
}, intervalMs);

loop().catch((error) => {
  console.error("worker fatal error", error);
  process.exit(1);
});
