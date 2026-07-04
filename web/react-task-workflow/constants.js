export const DEFAULT_NODE_TYPE = "llm_prompt";

export const NODE_TYPES = [
  "start",
  "llm_prompt",
  "validation_stage",
  "condition",
  "set_task_state",
  "mcp_tool",
  "portainer_template_preflight",
  "portainer_deploy_template",
  "portainer_deploy_verify",
  "subagent",
  "agent_loop",
  "llm_router",
  "user_input",
  "wait_condition",
  "finish",
];

export const STAGE_OPTIONS = ["", "planning", "execution", "validation", "done", "blocked", "paused", "failed"];

export const STATE_MAP_STAGES = ["planning", "execution", "validation", "done"];

export const EDGE_CONDITION_OPERATORS = ["always", "exists", "not_exists", "equals", "not_equals", "truthy", "falsy", "in"];

export const NODE_TYPE_PRESETS = [
  "llm_prompt",
  "condition",
  "validation_stage",
  "subagent",
  "agent_loop",
  "llm_router",
  "portainer_template_preflight",
  "portainer_deploy_template",
  "portainer_deploy_verify",
  "mcp_tool",
  "user_input",
  "wait_condition",
  "set_task_state",
  "finish",
];

export const NODE_TYPE_META = {
  start: {
    title: "Start",
    description: "Точка входа workflow.",
  },
  llm_prompt: {
    title: "LLM Step",
    description: "Модель сама решает ход рассуждения и может использовать инструменты по контексту.",
  },
  validation_stage: {
    title: "Validation Step",
    description: "LLM шаг для проверки результата и подготовки решения по маршруту.",
  },
  condition: {
    title: "Condition",
    description: "Явная проверка условия внутри графа.",
  },
  set_task_state: {
    title: "Set Task State",
    description: "Обновляет stage, status и текущий шаг задачи.",
  },
  mcp_tool: {
    title: "MCP Tool Step",
    description: "Workflow принудительно вызывает конкретный MCP tool, а не оставляет выбор модели.",
  },
  portainer_template_preflight: {
    title: "Portainer Preflight",
    description: "Детерминированно проверяет шаблон, стек, swarm и внешние сети перед деплоем.",
  },
  portainer_deploy_template: {
    title: "Portainer Deploy",
    description: "Деплоит Portainer custom template только по данным из preflight, без stackId от модели.",
  },
  portainer_deploy_verify: {
    title: "Portainer Verify",
    description: "Проверяет созданный стек и Swarm services после деплоя.",
  },
  subagent: {
    title: "Subagent Step",
    description: "Запускает узкого субагента для отдельной подзадачи.",
  },
  llm_router: {
    title: "LLM Router",
    description: "Модель анализирует запрос и выбирает нужную ветку выполнения.",
  },
  agent_loop: {
    title: "Agent Loop",
    description: "Агент вызывает MCP инструменты последовательно до получения финального ответа.",
  },
  user_input: {
    title: "User Input",
    description: "Останавливает выполнение и ждет действия пользователя.",
  },
  wait_condition: {
    title: "Wait Condition",
    description: "Запускает операцию (deploy, pull) и механически ждёт выполнения условия (контейнер запущен, сервис активен). Модель не участвует.",
  },
  finish: {
    title: "Finish",
    description: "Завершает workflow.",
  },
};

export function titleFromType(type) {
  const key = String(type || DEFAULT_NODE_TYPE).trim();
  return NODE_TYPE_META[key]?.title || "Node";
}

export function descriptionFromType(type) {
  const key = String(type || DEFAULT_NODE_TYPE).trim();
  return NODE_TYPE_META[key]?.description || "";
}

export function formatJson(value, fallback = {}) {
  return JSON.stringify(value ?? fallback, null, 2);
}

export function parseObjectJson(value, emptyValue = {}) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return { value: emptyValue, error: "" };
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { value: emptyValue, error: "Expected JSON object." };
    }
    return { value: parsed, error: "" };
  } catch (error) {
    return { value: emptyValue, error: error.message || "Invalid JSON." };
  }
}

export function parseJsonValue(value, emptyValue = null) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return { value: emptyValue, error: "" };
  }

  try {
    return { value: JSON.parse(trimmed), error: "" };
  } catch (error) {
    return { value: emptyValue, error: error.message || "Invalid JSON." };
  }
}
