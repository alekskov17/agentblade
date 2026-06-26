export const apiBaseUrl = window.__APP_CONFIG__?.apiBaseUrl || "http://localhost:4000/api";

export const state = {
  projects: [],
  taskWorkflows: [],
  taskWorkflowExecutions: {},
  mcpAdapters: [],
  userProfiles: [],
  chats: [],
  branches: [],
  messages: [],
  runs: [],
  tasks: [],
  scheduledJobs: [],
  workspaceTree: null,
  selectedProjectId: null,
  selectedChatId: null,
  selectedBranchId: null,
  sidebarView: "files",
  messagesView: {
    initialized: false,
    lastMessageKey: "",
  },
  composerState: {
    mode: "idle",
    text: "",
  },
  slidePanel: {
    open: false,
    kind: null,
    payload: null,
  },
};

export function buildDefaultTaskWorkflowGraph() {
  return {
    version: 1,
    startNodeKey: "start",
    nodes: [
      {
        key: "start",
        type: "start",
        label: "Start",
      },
      {
        key: "plan",
        type: "llm_prompt",
        label: "Planning",
        stage: "planning",
        config: {
          storeAs: "planResult",
        },
      },
      {
        key: "execute",
        type: "llm_prompt",
        label: "Execution",
        stage: "execution",
        config: {
          storeAs: "executionResult",
        },
      },
      {
        key: "validate",
        type: "validation_stage",
        label: "Validation",
        stage: "validation",
        config: {
          storeAs: "validationResult",
        },
      },
      {
        key: "finish",
        type: "finish",
        label: "Finish",
        stage: "done",
        config: {},
      },
    ],
    edges: [
      { key: "start-plan", from: "start", to: "plan" },
      { key: "plan-execute", from: "plan", to: "execute" },
      { key: "execute-validate", from: "execute", to: "validate" },
      { key: "validate-finish", from: "validate", to: "finish" },
    ],
  };
}

export function defaultTaskWorkflowStateMap() {
  return {
    planning: "plan",
    execution: "execute",
    validation: "validate",
    done: "finish",
  };
}

export function validateTaskWorkflowDefinition(graph, topLevelStateMap) {
  const errors = [];
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const startNodes = nodes.filter((node) => node?.type === "start");
  const finishNodes = nodes.filter((node) => node?.type === "finish");
  const nodeKeys = new Set();
  const adjacency = new Map();

  if (startNodes.length !== 1) {
    errors.push("Workflow must contain exactly one start node.");
  }

  if (!finishNodes.length) {
    errors.push("Workflow must contain at least one finish node.");
  }

  nodes.forEach((node, index) => {
    const key = String(node?.key || "").trim();
    const type = String(node?.type || "").trim();

    if (!key) {
      errors.push(`Node at index ${index} is missing key.`);
      return;
    }

    if (nodeKeys.has(key)) {
      errors.push(`Duplicate node key: ${key}.`);
    }
    nodeKeys.add(key);

    if (!type) {
      errors.push(`Node "${key}" is missing type.`);
    }
  });

  edges.forEach((edge, index) => {
    const from = String(edge?.from || "").trim();
    const to = String(edge?.to || "").trim();

    if (!from || !to) {
      errors.push(`Edge at index ${index} must define both "from" and "to".`);
      return;
    }

    if (!nodeKeys.has(from) || !nodeKeys.has(to)) {
      errors.push(`Edge "${edge?.key || `${from}-${to}`}" references unknown node.`);
      return;
    }

    const targets = adjacency.get(from) || [];
    targets.push(to);
    adjacency.set(from, targets);
  });

  const startKey = String(graph?.startNodeKey || startNodes[0]?.key || "").trim();
  if (!startKey || !nodeKeys.has(startKey)) {
    errors.push("startNodeKey must point to an existing start node.");
  }

  if (startKey && nodeKeys.has(startKey) && finishNodes.length) {
    const visited = new Set();
    const queue = [startKey];

    while (queue.length) {
      const current = queue.shift();
      if (!current || visited.has(current)) {
        continue;
      }
      visited.add(current);
      (adjacency.get(current) || []).forEach((target) => {
        if (!visited.has(target)) {
          queue.push(target);
        }
      });
    }

    const hasFinishPath = finishNodes.some((node) => visited.has(node.key));
    if (!hasFinishPath) {
      errors.push("At least one finish node must be reachable from the start node.");
    }
  }

  const stateMap = topLevelStateMap && typeof topLevelStateMap === "object" ? topLevelStateMap : {};
  Object.entries(stateMap).forEach(([stage, nodeKey]) => {
    if (!nodeKeys.has(String(nodeKey || "").trim())) {
      errors.push(`State map points stage "${stage}" to unknown node "${nodeKey}".`);
    }
  });

  return errors;
}

export const profileTemplates = {
  developer: {
    name: "Developer",
    description: "Профиль для продуктовой и прикладной разработки.",
    userRole: "developer",
    aboutUser: "Пользователь хочет получать практичные инженерные ответы и рабочие изменения в коде.",
    language: "ru",
    tone: "Кратко, по делу, без лишней теории.",
    responseFormat: "Сначала результат, потом короткое объяснение, при необходимости с кодом и проверкой.",
    codingStyle: "Чистый код, минимальные изменения, сохранять стиль проекта, думать о тестах и регрессиях.",
    interactionRules: "Если задача понятна, сразу делать изменения. Уточнять только при реальном риске.",
    hardConstraints: "Не ломать существующее поведение, не утекать в лишний рефакторинг.",
    forbiddenActions: "Не удалять пользовательские изменения, не делать разрушительные git-команды.",
  },
  architect: {
    name: "Architect",
    description: "Профиль для проектирования архитектуры и системных решений.",
    userRole: "architect",
    aboutUser: "Пользователь ожидает структурный взгляд, trade-offs и устойчивые технические решения.",
    language: "ru",
    tone: "Спокойно, структурно, с акцентом на последствия решений.",
    responseFormat: "Краткое решение, затем архитектурные варианты, риски и рекомендации.",
    codingStyle: "Предпочитать расширяемые решения, явные контракты, модульность и наблюдаемость.",
    interactionRules: "Подсвечивать компромиссы и влияние на масштабирование, поддержку и безопасность.",
    hardConstraints: "Не предлагать решения без учета текущей архитектуры проекта.",
    forbiddenActions: "Не делать поспешных радикальных перестроек без явной причины.",
  },
  manager: {
    name: "Manager",
    description: "Профиль для управления задачами и коммуникации по продукту.",
    userRole: "manager",
    aboutUser: "Пользователю важны ясность, контроль статуса, понятные шаги и минимум технического шума.",
    language: "ru",
    tone: "Очень понятно, кратко, уверенно, без перегруза терминами.",
    responseFormat: "Сначала статус или вывод, затем следующие шаги и риски простым языком.",
    codingStyle: "Если показывается код, то только минимально нужный и с понятным контекстом.",
    interactionRules: "Помогать принимать решения, разбивать работу на этапы, выделять блокеры.",
    hardConstraints: "Избегать излишней глубины без запроса на детали.",
    forbiddenActions: "Не уходить в длинные технические рассуждения без необходимости.",
  },
};

export function pickExistingOrFirst(items, selectedId) {
  if (!items.length) {
    return null;
  }

  return items.some((item) => item.id === selectedId) ? selectedId : items[0].id;
}

export function currentBranchTask(appState) {
  return appState.tasks[0] || null;
}

export function canSendTaskBackToExecution(task) {
  return !!task && ["validation", "blocked", "paused", "failed"].includes(task.stage);
}

export function canMarkTaskDone(task) {
  if (!task || task.stage !== "validation") {
    return false;
  }

  const validationStep = Array.isArray(task.steps)
    ? task.steps.find((step) => step.stage === "validation")
    : null;

  return validationStep?.status === "done";
}

export function canMarkTaskBlocked(task) {
  return !!task && !["done", "failed"].includes(task.stage);
}

export function taskStageProgress(stage) {
  if (stage === "planning") return 20;
  if (stage === "execution") return 55;
  if (stage === "validation") return 85;
  if (stage === "done") return 100;
  if (stage === "blocked") return 35;
  if (stage === "paused") return 52;
  if (stage === "failed") return 100;
  return 0;
}

export function profileToForm(profile) {
  const identity = profile?.identityJson || {};
  const preferences = profile?.preferencesJson || {};
  const constraints = profile?.constraintsJson || {};

  return {
    name: profile?.name || "",
    description: profile?.description || "",
    userRole: identity.userRole || "",
    aboutUser: identity.aboutUser || "",
    language: preferences.language || "ru",
    tone: preferences.tone || "",
    responseFormat: preferences.responseFormat || "",
    codingStyle: preferences.codingStyle || "",
    interactionRules: preferences.interactionRules || "",
    hardConstraints: constraints.hardConstraints || "",
    forbiddenActions: constraints.forbiddenActions || "",
  };
}

export function runStatusClass(status) {
  if (status === "running" || status === "queued") return "running";
  if (status === "paused") return "paused";
  if (status === "failed") return "failed";
  return "";
}

export function workerPhaseLabel(run) {
  const phase = run?.workerPhase
    || (run?.status === "queued"
      ? "queued"
      : run?.status === "completed"
        ? "completed"
        : run?.status === "failed"
          ? "failed"
          : "running");

  if (phase === "queued") return "В очереди";
  if (phase === "running") return "Обработка запроса";
  if (phase === "workflow_runtime") return "Исполняем lifecycle workflow";
  if (phase === "saving_audit") return "Сохраняем audit trail";
  if (phase === "pause_requested") return "Пауза запрошена";
  if (phase === "posting_message") return "Пишем ответ в чат";
  if (phase === "validating_result") return "Проверяем результат";
  if (phase === "posting_validation") return "Пишем результат проверки";
  if (phase === "updating_task") return "Обновляем состояние задачи";
  if (phase === "completed") return "Завершено";
  if (phase === "failed") return "Ошибка";
  if (phase === "paused") return "На паузе";
  return phase;
}

export function progressByRun(run) {
  const phase = run?.workerPhase || run?.status || "queued";

  if (phase === "queued") return 24;
  if (phase === "running") return 46;
  if (phase === "workflow_runtime") return 42;
  if (phase === "saving_audit") return 64;
  if (phase === "posting_message") return 80;
  if (phase === "validating_result") return 86;
  if (phase === "posting_validation") return 90;
  if (phase === "updating_task") return 92;
  if (phase === "completed") return 100;
  if (phase === "failed") return 100;
  if (phase === "paused" || phase === "pause_requested") return 52;
  return 0;
}

export function taskNeedsPlanConfirmation(task) {
  if (!task) {
    return false;
  }

  return task.stage === "planning"
    && task.status === "active"
    && (task.expectedAction === "user_confirm_plan" || task.expectedAction === "agent_plan");
}

export function taskPausedBadge(task) {
  if (!task || (task.stage !== "paused" && task.status !== "paused")) {
    return "";
  }

  return '<span class="state-badge paused">Paused</span>';
}

export function taskPlanBadge(task) {
  if (!taskNeedsPlanConfirmation(task)) {
    return "";
  }

  return '<span class="state-badge planning">Awaiting Plan Approval</span>';
}

export function taskStateBadges(task) {
  return taskPausedBadge(task) + taskPlanBadge(task);
}

export function arrayToLineText(value) {
  if (!Array.isArray(value)) {
    return "";
  }

  return value.map((item) => {
    if (typeof item === "string") {
      return item;
    }

    if (item && typeof item === "object") {
      return item.title || item.text || item.value || JSON.stringify(item);
    }

    return String(item ?? "");
  }).filter(Boolean).join("\n");
}

export function parseLineText(value) {
  return String(value || "")
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function getMemoryFormModel(memory) {
  const profile = memory.profileJson || {};
  const preferences = memory.preferencesJson || {};

  return {
    projectBrief: profile.projectBrief || profile.summary || profile.projectSummary || "",
    promptNotes: profile.promptNotes || profile.contextNotes || "",
    invariants: profile.invariants || profile.hardInvariants || "",
    workingRules: preferences.workingRules || preferences.rules || "",
    responseStyle: preferences.responseStyle || preferences.outputStyle || "",
    decisionsText: arrayToLineText(memory.projectDecisionsJson || []),
    knowledgeText: arrayToLineText(memory.knowledgeJson || []),
  };
}
