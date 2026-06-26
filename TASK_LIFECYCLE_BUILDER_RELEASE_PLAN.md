# Task Lifecycle Builder Release Plan

## Goal

Реализовать в проекте настраиваемый lifecycle engine для задач с project-level workflow definitions и UI-конструктором, не ломая текущую модель `Task` / `Run` / `TaskStep`.

## Product Scope

Что должно появиться в результате:

- project-level workflow definition;
- versioned lifecycle schema;
- execution engine в `worker`;
- привязка workflow к проекту;
- node-level execution audit;
- простой UI builder без canvas;
- поддержка branching;
- support для prompt/data/tool/subagent nodes в MVP-последовательности;
- backward compatibility для текущего fixed flow.

## Non-Goals For First Release

Что не делаем в первом релизе:

- полноценный drag-and-drop canvas editor;
- arbitrary scripting inside workflow nodes;
- полностью произвольные business states вместо текущих верхнеуровневых стадий;
- сложный distributed orchestration между несколькими worker-процессами;
- визуальный debugger уровня BPMN studio.

## Release Strategy

Релиз делать поэтапно, через внутренний feature flag.

Принцип rollout:

- existing tasks продолжают работать по старому flow;
- новый workflow engine включается только для проектов с явно назначенным lifecycle definition;
- на раннем этапе новый engine поддерживает current behavior 1:1;
- builder UI открывается только для тестовых проектов.

## High-Level Phases

1. Design and contracts
2. Data model and backend CRUD
3. Worker runtime foundation
4. Current flow migration into definition
5. Simple builder UI
6. Conditional branching
7. MCP and user-input nodes
8. Subagent node
9. Hardening, observability, rollout

## Phase 1. Design And Contracts

### Objective

Зафиксировать execution model до начала активной разработки.

### Tasks

- описать ownership model:
  - `Task` = product state;
  - `Run` = execution envelope;
  - workflow definition = execution recipe;
  - workflow execution state = runtime position;
- определить fixed top-level states:
  - `planning`
  - `execution`
  - `validation`
  - `done`
  - system states: `blocked`, `paused`, `failed`;
- определить node taxonomy for MVP;
- определить edge/condition model;
- определить execution limits and safety constraints;
- определить backward compatibility strategy.

### Deliverables

- ADR: lifecycle builder architecture;
- JSON schema draft for workflow definition;
- state mapping table: workflow node -> task stage updates;
- rollout decision for feature flags.

### Exit Criteria

- понятно, как definition хранится;
- понятно, как worker выбирает old/new engine;
- понятно, какие node types входят в MVP.

## Phase 2. Data Model And Backend CRUD

### Objective

Добавить persistence слой для lifecycle definitions и runtime execution traces.

### Tasks

- добавить Prisma models:
  - `TaskWorkflowDefinition`
  - `TaskWorkflowVersion`
  - `TaskWorkflowNode`
  - `TaskWorkflowEdge`
  - `TaskWorkflowExecution`
  - `TaskWorkflowNodeExecution`
- привязать definition к `Project`;
- поддержать `draft` / `active` / `archived` status;
- сделать versioning;
- сделать NestJS module/controllers/services;
- добавить API для:
  - list definitions;
  - create definition;
  - update draft;
  - publish version;
  - assign active workflow to project;
  - get workflow graph;
  - get execution trace.

### Deliverables

- Prisma migration;
- NestJS module `task-workflows`;
- API endpoints for definitions and executions.

### Exit Criteria

- definition можно создать и прочитать через API;
- version можно publish;
- project может ссылаться на active workflow.

## Phase 3. Worker Runtime Foundation

### Objective

Подготовить `worker` к execution engine без слома текущего поведения.

### Tasks

- разрезать `worker/worker.js` на модули;
- выделить:
  - API client;
  - model client;
  - MCP client;
  - task updater;
  - audit writer;
  - workflow executor interface;
- ввести execution context object;
- добавить engine switch:
  - `legacy`
  - `workflow`;
- определить node handler contract:
  - input state;
  - output state;
  - next edge decision;
  - side effects policy.

### Deliverables

- новый модульный runtime layer;
- interface `executeRun(runId)`;
- feature flag `TASK_WORKFLOW_ENGINE_ENABLED`.

### Exit Criteria

- legacy execution продолжает работать;
- новый runtime path можно вызвать без продовых side effects.

## Phase 4. Current Flow Migration Into Definition

### Objective

Сначала представить текущий lifecycle как workflow definition 1:1.

### Tasks

- закодировать current lifecycle как default system definition;
- сделать node types только для текущего behavior:
  - `start`
  - `llm_prompt`
  - `set_task_state`
  - `finish`
- научить workflow executor проходить этот definition;
- сравнить old worker и new workflow path на одинаковом run scenario;
- добавить fallback на legacy path при любой execution error.

### Deliverables

- `default-linear-lifecycle` definition;
- workflow executor, повторяющий текущее поведение;
- regression scenarios.

### Exit Criteria

- для тестового проекта новый engine даёт то же поведение, что и старый;
- `Task.stage`, `TaskStep`, `Run.status`, `workerPhase` не расходятся.

## Phase 5. Simple Builder UI

### Objective

Дать возможность редактировать lifecycle без canvas.

### Tasks

- добавить новый раздел в UI проекта:
  - `Task Lifecycle`;
- сделать form-based editor:
  - список nodes;
  - список edges;
  - property panel;
  - publish button;
- поддержать node ordering and labels;
- показывать top-level stage binding node-а;
- добавить basic validation:
  - one start node;
  - reachable finish path;
  - no dangling edges;
  - valid node config.

### Deliverables

- lifecycle editor UI;
- definition preview;
- validation errors in UI.

### Exit Criteria

- можно создать draft definition;
- можно редактировать nodes/edges;
- можно publish and assign to project.

## Phase 6. Conditional Branching

### Objective

Сделать реальную ветвящуюся логику.

### Tasks

- добавить node type `condition`;
- определить condition DSL:
  - сравнение строк;
  - флаги;
  - статус tool execution;
  - structured LLM decision output;
- реализовать branch selection in worker;
- добавить UI editor для edge conditions;
- добавить audit trail:
  - evaluated condition;
  - selected edge;
  - fallback path.

### Deliverables

- branching support in engine;
- edge-condition editor;
- execution trace for branch decisions.

### Exit Criteria

- workflow может идти по разным веткам;
- branch decisions воспроизводимы и видимы в trace.

## Phase 7. MCP And User Input Nodes

### Objective

Добавить практические runtime nodes для реальной работы.

### Tasks

- добавить node `mcp_tool`;
- добавить node `user_input`;
- реализовать prompt/context bindings:
  - project memory;
  - branch memory;
  - task fields;
  - previous node outputs;
  - MCP result summaries;
- реализовать pause/wait semantics для `user_input`;
- показать waiting node в UI.

### Deliverables

- MCP tool node;
- user input / approval node;
- runtime data-binding layer.

### Exit Criteria

- workflow умеет остановиться на user input;
- workflow умеет вызвать MCP node и использовать output дальше.

## Phase 8. Subagent Node

### Objective

Добавить ограниченную оркестрацию саб-агентов.

### Tasks

- определить MVP semantics для `subagent`:
  - isolated prompt;
  - bounded context;
  - bounded output;
  - no recursive unlimited spawning;
- определить лимиты:
  - max subagents per run;
  - max nesting depth = 1;
  - timeout;
  - token budget;
- реализовать `subagent` node handler;
- добавить aggregation contract:
  - summary;
  - structured result;
  - failure handling;
- добавить trace and cost accounting.

### Deliverables

- bounded subagent node;
- cost/risk guardrails;
- audit for subagent runs.

### Exit Criteria

- workflow может вызвать узкого саб-агента;
- output возвращается в parent flow;
- runaway recursion исключена контрактом.

## Phase 9. Hardening, Observability, Rollout

### Objective

Довести решение до безопасного rollout.

### Tasks

- добавить structured logs for workflow execution;
- сделать execution timeline UI;
- добавить retry policy только для безопасных node types;
- добавить dead-loop protection:
  - max node visits;
  - max workflow steps;
  - max wall-clock time;
- добавить fallback behavior;
- провести staged rollout:
  - dev projects;
  - internal projects;
  - selected production projects.

### Deliverables

- workflow execution logs;
- execution timeline;
- rollout checklist;
- incident rollback procedure.

### Exit Criteria

- rollout возможен без остановки старых проектов;
- есть понятный rollback;
- есть runtime guards.

## MVP Node Types

Первый минимальный набор:

- `start`
- `llm_prompt`
- `set_task_state`
- `condition`
- `mcp_tool`
- `user_input`
- `finish`

Второй этап:

- `subagent`
- `merge`
- `template_transform`

## Execution Model

### Product truth

- `Task.stage` остаётся верхнеуровневой business стадией;
- `Run` остаётся основной записью исполнения;
- workflow runtime хранит pointer на current node и execution data;
- `TaskStep` можно сохранить как user-visible milestones, а не как реальную graph topology.

### Runtime truth

Для каждого execution сохранять:

- active workflow version;
- current node id;
- node outputs;
- selected edges;
- waiting reason;
- final result;
- failure reason.

## Suggested Backlog Order

### Milestone A

- Phase 1
- Phase 2
- Phase 3

Результат:

- foundation без пользовательской ценности, но с готовой архитектурой.

### Milestone B

- Phase 4
- Phase 5

Результат:

- editor и новый engine уже работают на current linear flow.

### Milestone C

- Phase 6
- Phase 7

Результат:

- реальные branching и interactive workflows.

### Milestone D

- Phase 8
- Phase 9

Результат:

- subagents и production-hardening.

## Technical Tasks Breakdown

### Backend

- Prisma schema expansion
- migrations
- new NestJS module
- workflow validation service
- project assignment API
- execution trace API

### Worker

- worker refactor
- workflow executor
- node registry
- condition evaluator
- runtime persistence adapter
- user wait/resume handling
- MCP node handler
- subagent node handler

### Frontend

- lifecycle editor section
- draft/publish UX
- node config forms
- edge condition editor
- execution trace viewer
- waiting state UI

## Risks

### Architectural risks

- часть lifecycle logic останется hardcoded;
- runtime state и `Task.stage` разойдутся;
- слишком быстро добавятся "магические" node types без контрактов.

### Product risks

- builder окажется слишком сложным для пользователя;
- без execution trace flow будет невозможно отлаживать;
- subagent node взорвёт cost profile.

### Delivery risks

- UI editor окажется дороже runtime;
- worker refactor займёт больше времени, чем ожидается;
- regression в legacy task execution.

## Guardrails

Сразу заложить ограничения:

- no arbitrary JS execution in conditions;
- max workflow steps per run;
- max node revisits;
- max subagent count;
- max MCP calls per run;
- timeout per node;
- versioned publish only;
- no editing published version in place.

## Testing Plan

### Unit tests

- workflow validation
- node config parsing
- condition evaluation
- edge selection
- task stage mapping

### Integration tests

- linear default workflow
- conditional branch workflow
- user input pause/resume
- MCP node execution
- failure and fallback path

### Regression tests

- compare legacy and workflow execution on baseline scenarios

## Release Readiness Checklist

- active workflow can be published and assigned
- worker executes default definition successfully
- branch conditions are logged
- user input node pauses and resumes correctly
- rollback to legacy engine works
- UI shows active node and execution history
- loop protection works
- test suite covers baseline paths

## Recommended Team Execution Order

1. Backend contracts first
2. Worker foundation second
3. Default workflow migration third
4. Builder UI fourth
5. Branching and MCP fifth
6. Subagents last

## First Executable Sprint

Если запускать работу сразу, первый спринт должен включать только это:

1. Описать workflow JSON schema и node taxonomy.
2. Добавить Prisma models и API CRUD для definitions.
3. Сделать feature flag и engine switch в worker.
4. Вынести current linear lifecycle в definition.
5. Подготовить минимальный editor UI для draft/view.

Результат первого спринта:

- архитектура уже не hardcoded;
- можно гонять default lifecycle через новый engine;
- есть база для дальнейшего branching.
