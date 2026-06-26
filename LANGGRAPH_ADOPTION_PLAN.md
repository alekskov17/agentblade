# LangGraph Adoption Plan

## Goal

Оценить, стоит ли внедрять `LangGraph` для оркестрации саб-агентов и задач в текущий проект `ai_web_server_agent`, и если да, то как внедрять его без дублирования существующей доменной модели `Task` / `TaskStep` / `Run`.

## Current Architecture

Сейчас в проекте уже есть собственный orchestration foundation:

- `Run` как единица исполнения;
- `Task` и `TaskStep` как пользовательская и UI-видимая модель процесса;
- `workerPhase` и `status` как coarse-grained state machine;
- Redis queue для запуска run-ов;
- `worker/worker.js` как исполняющий runtime;
- polling UI для отображения статуса и прогресса;
- pause/resume semantics на уровне `Task` и частично `Run`;
- MCP tool selection и invocation в worker.

Это значит, что `LangGraph` не должен становиться новым source of truth для продукта. Его правильная роль здесь:

- внутренний runtime orchestration внутри `worker`;
- execution graph для planning / execution / validation;
- механизм subagent fan-out / fan-in;
- checkpoint/resume layer для долгих run-ов;
- event source для более детального streaming в UI.

## Recommendation

Рекомендация: **внедрять `LangGraph` ограниченно и поэтапно**, начиная с `worker`, без переноса продуктовой модели в LangGraph.

Подход:

- оставить `Postgres + Prisma` основной бизнес-моделью;
- оставить `Task`, `TaskStep`, `Run` API-контрактом для UI и backend;
- встроить `LangGraph` только в runtime исполнения задач;
- маппить graph state в текущие сущности, а не наоборот;
- сначала покрыть один execution path: `planning -> execution -> validation`.

## Where LangGraph Fits Best

### 1. Worker runtime

Наиболее естественная точка внедрения — `worker`.

Сейчас worker:

- получает `runId` из Redis;
- тянет контекст из API;
- вручную собирает инструкции;
- вручную вызывает модель;
- вручную обновляет audit/state.

`LangGraph` здесь может взять на себя:

- stateful orchestration;
- conditional routing;
- subagent spawning;
- retry / evaluator loops;
- pause/resume через checkpoints;
- structured streaming событий.

### 2. Multi-agent task decomposition

Для вашего кейса особенно полезен паттерн `orchestrator-worker`:

- orchestrator разбивает задачу;
- создаёт worker sub-tasks;
- агрегирует результаты;
- возвращает итог в доменную модель `Task`/`Run`.

Это хорошо совпадает с задачами вроде:

- изменения в нескольких файлах;
- параллельного анализа backend/frontend;
- раздельных саб-агентов для code search, implementation, validation;
- изолированной проверки MCP tool usage.

### 3. Human-in-the-loop

Ваши `pause/resume` уже есть на уровне `Task`.

`LangGraph` добавит:

- точные interrupt points;
- возобновление с checkpoint, а не только с coarse task state;
- более безопасную остановку перед risky action;
- approval gates для destructive MCP / sandbox операций.

## Expected Advantages

### Product / architecture

- Более выразимая orchestration-модель, чем ручной `if/else` в worker.
- Нативная поддержка multi-step и multi-agent execution graph.
- Более аккуратный переход от простого single-run worker к long-running agent runtime.
- Легче добавлять новые execution patterns: routing, evaluator loop, orchestrator-worker, retries.

### Reliability

- Durable execution и checkpoints полезны для длинных run-ов и пауз.
- Fault tolerance лучше, чем у текущего линейного worker flow.
- Interrupt-based resume лучше соответствует already existing `pause_requested`.

### Observability

- Детализированные graph events.
- Более естественная интеграция с streaming UI.
- Упрощение трассировки узких мест в сложных задачах.

### Multi-agent capabilities

- Параллельные subagents.
- Явный fan-out / fan-in.
- Изоляция state между orchestrator и worker nodes.
- Возможность позже выделить отдельные роли: planner, implementer, reviewer, MCP operator.

## Main Risks

### 1. Model duplication risk

Самый большой риск — случайно получить **две state machines**:

- текущая продуктовая: `Task`, `TaskStep`, `Run`, `workerPhase`;
- новая runtime state machine внутри LangGraph.

Если маппинг будет размыт, появятся:

- race conditions;
- расхождения между UI и runtime;
- сложный дебаг;
- хрупкие resume semantics.

Митигировать:

- продуктовая модель остаётся canonical;
- LangGraph state хранит только runtime execution context;
- переходы stage/status подтверждаются через явный adapter layer;
- один graph run = один `Run`.

### 2. Overengineering risk

Текущий проект ещё не завершил:

- auth/multi-user;
- realtime streaming;
- security/policy engine;
- полноценный sandbox contract.

Если внедрять LangGraph слишком рано и широко, есть риск усложнить систему быстрее, чем будут закрыты базовые platform gaps.

Митигировать:

- не внедрять в `api` и UI на первом этапе;
- не переписывать всё orchestration сразу;
- сначала ограничить scope одним worker execution flow.

### 3. Persistence collision

У LangGraph есть собственная persistence/checkpoint model. У вас уже есть:

- `Run`;
- `Task`;
- `TaskStep`;
- `Branch` working memory;
- project/user memory.

Если без правил смешать эти слои, появится путаница:

- что хранится в LangGraph checkpointer;
- что хранится в Postgres;
- что считается short-term memory;
- что считается durable business state.

Митигировать:

- LangGraph checkpointer хранит только execution snapshot;
- business state и audit остаются в Postgres;
- branch/project memory не дублировать в checkpointer полностью, а инжектить в graph input.

### 4. Node.js / TypeScript migration cost

Сейчас `worker` написан как plain CommonJS JS.

`LangGraph` лучше ляжет в:

- TypeScript;
- typed state;
- Zod schemas;
- более модульный runtime.

Это означает, что почти наверняка сначала придётся:

- вынести worker logic из одного файла;
- перевести worker на TypeScript;
- формализовать node contracts.

### 5. Operational complexity

С добавлением LangGraph вы получите:

- новую runtime abstraction;
- дополнительную operational surface;
- новые failure modes в checkpoint/replay/resume;
- потребность в graph-level тестах.

## Decision

### Short verdict

`LangGraph` **подходит проекту**, если цель — действительно строить долгоживущий runtime для задач, саб-агентов, пауз, проверок и сложного MCP-assisted execution.

`LangGraph` **не нужен**, если ближайшие 2-3 месяца вы хотите только:

- простой sequential worker;
- один агент без fan-out;
- минимум pause/resume;
- линейный flow без subagents.

Для текущей архитектуры verdict такой:

- **Да, внедрять имеет смысл.**
- **Но только как worker-runtime layer, а не как новую доменную платформу.**

## Implementation Plan

### Phase 0. Readiness and design

Цель: не писать код, пока не зафиксирован mapping между доменной моделью и graph runtime.

Сделать:

- описать canonical state ownership:
  - `Run` = business execution envelope;
  - `Task` = user-visible workflow state;
  - `LangGraph state` = internal runtime context;
- описать `Run -> Graph thread` mapping;
- определить interrupt policy:
  - user pause;
  - approval before write/destructive actions;
  - MCP failure escalation;
- описать event model для UI.

Deliverables:

- runtime ADR;
- graph state schema draft;
- run lifecycle mapping table.

### Phase 1. Refactor worker into modular runtime

Цель: подготовить кодовую базу к LangGraph без немедленного полного внедрения.

Сделать:

- перевести `worker` на TypeScript;
- разрезать `worker.js` на модули:
  - API client;
  - prompt/context builder;
  - MCP tool planner;
  - task state parser/updater;
  - model client;
  - runtime coordinator;
- ввести typed contracts через `zod`.

Deliverables:

- `worker/src/*`;
- отдельный модуль обновления task/run state;
- unit tests на parsing и state transitions.

### Phase 2. Introduce LangGraph for single-agent execution

Цель: заменить ручной linear flow на graph для одного run без саб-агентов.

Первый graph:

- `load_context`
- `plan_or_continue`
- `maybe_select_mcp_tool`
- `call_model`
- `parse_task_state`
- `persist_audit`
- `decide_next_stage`

Правила:

- graph работает в пределах одного `Run`;
- все внешние side effects проходят через adapter functions;
- `Task`/`Run` обновляются только из persistence adapter.

Deliverables:

- первый compiled graph в worker;
- feature flag `LANGGRAPH_ENABLED`;
- fallback на старый worker path.

### Phase 3. Add checkpoints and pause/resume

Цель: совместить текущий `pause_requested` flow с graph interrupts.

Сделать:

- ввести persistent checkpointer;
- использовать `run.id` как stable `thread_id`;
- на safe checkpoints проверять `pause_requested`;
- при user pause вызывать interrupt path вместо грубой ручной логики;
- при resume продолжать тот же graph thread.

Deliverables:

- deterministic pause/resume;
- documented resume semantics;
- integration tests на interrupted run.

### Phase 4. Add orchestrator-worker subagents

Цель: включить реальную оркестрацию саб-агентов.

Первый практический сценарий:

- orchestrator анализирует задачу;
- порождает worker nodes по областям:
  - code-search;
  - backend implementation;
  - frontend implementation;
  - validation/review;
- агрегирует результаты в общий audit/result.

Сделать:

- ограничить максимум параллельных subagents;
- определить shared state reducer;
- добавить budget limits:
  - max subagent count;
  - max tool calls;
  - max retries;
  - max token budget per run.

Deliverables:

- orchestrator-worker graph;
- parallel fan-out for bounded subtasks;
- guardrails for cost and runaway branching.

### Phase 5. Streaming and UI integration

Цель: уйти от coarse polling к execution event stream.

Сделать:

- публиковать graph execution events;
- маппить node updates в UI-friendly event format;
- показывать:
  - active node;
  - subagent count;
  - tool call progress;
  - interrupt waiting state;
  - validation loop status.

Deliverables:

- worker event stream adapter;
- API streaming endpoint or brokered event relay;
- UI run timeline improvements.

## Data Ownership Rules

Чтобы внедрение не стало хаотичным, зафиксировать такие правила:

- `Postgres` хранит product truth.
- `Run` — главный идентификатор исполнения.
- `run.id` используется как `LangGraph thread_id`.
- `Task` и `TaskStep` обновляются только через явный adapter/service layer.
- checkpoint data не подменяет audit trail.
- MCP tool outputs, approvals и failures пишутся и в run audit, и при необходимости в graph state.

## Recommended Initial Graph State

Минимальный state:

- `runId`
- `projectId`
- `chatId`
- `branchId`
- `taskId`
- `messages`
- `workingMemory`
- `projectMemory`
- `taskSnapshot`
- `selectedTools`
- `toolAudit`
- `intermediateOutputs`
- `currentNode`
- `interruptReason`
- `finalReply`
- `taskStateUpdate`
- `stepUpdate`

Не хранить в graph state всё подряд:

- полные ORM objects;
- лишние historical snapshots;
- дубли всей branch history.

## Technical Preconditions

Перед внедрением желательно закрыть минимум:

- worker TypeScript migration;
- unified model client abstraction;
- deterministic API client for run/task updates;
- structured logging;
- test harness for worker flows.

## Success Criteria

Внедрение можно считать удачным, если:

- один `Run` надёжно возобновляется после pause/resume;
- worker graph не расходится с `Task`/`Run` state;
- есть хотя бы один production-usable orchestrator-worker flow;
- subagent fan-out ограничен и наблюдаем;
- UI видит более детальные execution states, чем сейчас;
- fallback на non-LangGraph path всё ещё возможен во время rollout.

## Adoption Order

Рекомендуемый порядок:

1. Design mapping and ownership rules.
2. Refactor worker to TypeScript modules.
3. Add LangGraph for single-run sequential execution.
4. Add checkpoint + interrupt support.
5. Add orchestrator-worker subagents.
6. Add richer streaming/UI integration.

## Sources Consulted

Актуальные материалы проверены 24 июня 2026 года:

- LangGraph overview: https://docs.langchain.com/oss/javascript/langgraph/overview
- Workflows and agents: https://docs.langchain.com/oss/javascript/langgraph/workflows-agents
- Persistence: https://docs.langchain.com/oss/javascript/langgraph/persistence
- Interrupts: https://docs.langchain.com/oss/javascript/langgraph/interrupts
- Streaming: https://docs.langchain.com/oss/javascript/langgraph/streaming
