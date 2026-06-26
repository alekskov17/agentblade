# Task Lifecycle Builder Evaluation

## Short Answer

Да, встроить свой UI-конструктор жизненного цикла задачи в этот проект **реально**.

Но это уже не "добавить экран". Это отдельный platform layer:

- workflow definition;
- workflow execution engine;
- graph editor UI;
- runtime binding между workflow и `Task` / `Run` / `worker`.

По сложности это **medium-high / high** изменение.

## Why This Fits Better Than LangGraph For You

Если у вас уже есть:

- свой `Task`;
- свой `Run`;
- свой `TaskStep`;
- свой UI;
- свой worker;

то собственный lifecycle builder выглядит логичнее, если цель:

- сохранить продуктовую модель как есть;
- дать пользователю настраивать flow;
- оставить контроль над execution contract;
- не тащить внешний orchestration runtime.

Иными словами:

- `LangGraph` решает orchestration runtime;
- ваш конструктор решает **product-level configurable workflow**.

Это разные уровни.

Для вашего кейса product-level configurable workflow сейчас выглядит естественнее.

## Current Constraints In The Code

Сейчас архитектура жёстко заточена под фиксированный flow:

- `Task.stage` — одна строка со значениями вроде `planning`, `execution`, `validation`, `done`, `blocked`, `paused`, `failed`;
- `TasksService` содержит фиксированный `ALLOWED_STAGE_TRANSITIONS`;
- `RunsService.syncTaskWithRun()` вручную знает, какие steps относятся к planning/execution/validation;
- UI в `web/public/js/state.js` и `web/public/js/actions.js` содержит жёсткие правила:
  - progress bar;
  - доступность кнопок;
  - logic `canMarkTaskDone`;
  - logic `canSendTaskBackToExecution`.

Это значит:

- простой "редактор переходов" поверх текущей схемы не взлетит;
- нужно вынести lifecycle из hardcoded logic в конфигурируемую модель.

## Your Proposed Model

Ваше описание разумно сводится к 3 слоям.

### 1. Workflow Definition

Что может настроить пользователь:

- состояния задачи;
- переходы между ними;
- условия ветвления;
- prompt nodes;
- data-mapping nodes;
- subagent nodes;
- MCP/tool nodes;
- merge/aggregation nodes;
- terminal nodes.

### 2. Runtime Execution

Что делает система:

- запускает execution graph;
- хранит execution state;
- передаёт данные между узлами;
- вызывает LLM / MCP / subagent / sandbox;
- обновляет `Task` и `Run`.

### 3. UI Builder

Что видит пользователь:

- canvas / flow editor;
- узлы и связи;
- вход/выход узлов;
- условия переходов;
- prompt templates;
- bindings к task context / branch memory / project memory / previous node outputs.

## What Can Stay Fixed

Ваше ограничение "у задачи есть 4 фиксированных состояния, но переходы между ними разные" очень полезно.

Если зафиксировать верхнеуровневые стадии, это сильно снижает сложность.

Лучший вариант:

- сохранить верхнеуровневые business states:
  - `planning`
  - `execution`
  - `validation`
  - `done`

и добавить:

- system states:
  - `blocked`
  - `paused`
  - `failed`

Но внутри каждой стадии разрешить произвольный mini-graph.

То есть:

- `Task.stage` остаётся coarse state для UI и API;
- lifecycle builder управляет внутренним маршрутом внутри стадии и переходом между стадиями.

Это намного проще, чем делать полностью произвольный workflow engine без fixed stages.

## Recommended Architecture

### Option A. Full custom workflow engine

Пользователь строит произвольный граф из узлов.

Плюсы:

- максимум гибкости;
- можно делать сложные branching/subagent сценарии;
- получится реальный no-code/low-code agent workflow builder.

Минусы:

- максимальная сложность;
- нужно решать execution semantics, retries, cycles, data contracts, observability;
- выше риск нестабильности.

Оценка: **слишком тяжело как первый шаг**.

### Option B. Stage-based workflow builder

Есть фиксированные верхние стадии, а внутри каждой стадии пользователь настраивает flow из узлов.

Например:

- `planning`: classify -> ask clarifying question OR produce plan;
- `execution`: implement -> call MCP -> spawn subagent -> aggregate;
- `validation`: self-check -> tests -> review -> finish.

Плюсы:

- сохраняет текущую модель `Task`;
- легче встроить в существующий UI;
- меньше миграционный риск;
- проще rollback.

Минусы:

- не полный arbitrary BPMN-like engine;
- часть гибкости ограничена stage boundaries.

Оценка: **лучший вариант для этого проекта**.

### Option C. Transition rules only

Редактируются только переходы между фиксированными состояниями без node graph.

Плюсы:

- быстро сделать;
- малый объём изменений.

Минусы:

- не решает вашу цель про prompt nodes, subagents, branching и data mixing;
- останется почти такой же прямолинейный runtime.

Оценка: **слишком слабый вариант**.

## What Needs To Be Added

### 1. New database layer

Понадобятся новые сущности.

Минимально:

- `TaskWorkflowDefinition`
- `TaskWorkflowNode`
- `TaskWorkflowEdge`
- `TaskWorkflowVersion`
- `TaskExecutionState`
- `TaskExecutionNodeRun`

Примерно по смыслу:

- definition: шаблон workflow для проекта;
- version: versioned snapshot;
- node: один узел graph;
- edge: связь и условие;
- execution state: где именно сейчас находится конкретная задача;
- node run: история выполнения конкретного узла.

### 2. Runtime interpreter

Нужен interpreter в `worker`, который умеет:

- загрузить workflow definition;
- определить стартовый node;
- выполнить node handler;
- сохранить output;
- вычислить next edges;
- обработать branch/merge;
- обновить `Task.stage`, `currentStep`, `expectedAction`.

Фактически это будет ваш mini workflow engine.

### 3. Node type system

Нужны типы узлов.

Рекомендованный начальный набор:

- `start`
- `llm_prompt`
- `condition`
- `mcp_tool`
- `subagent`
- `merge`
- `set_task_state`
- `user_input`
- `finish`

Этого уже достаточно для большинства нужных сценариев.

### 4. Expression / condition layer

Нужен способ описывать:

- если ответ модели такой-то -> идти сюда;
- если MCP вернул ошибку -> идти туда;
- если user confirmation нужен -> пауза;
- если subagent не справился -> fallback node.

Лучше делать не arbitrary JS, а ограниченный DSL/JSON rules.

Иначе быстро получите security и maintenance проблемы.

### 5. Graph editor UI

Нужен visual editor.

В вашем текущем vanilla JS UI это возможно, но:

- неудобно развивать;
- много ручного DOM-кода;
- высокая сложность поддержки drag/drop canvas.

Практический вывод:

- либо добавить отдельный изолированный editor module на React + graph library;
- либо делать упрощённый табличный/step builder без свободного canvas на первом этапе.

## UI Complexity

### If you want real drag-and-drop graph builder

Сложность высокая.

Понадобится:

- canvas;
- nodes;
- edge editing;
- zoom/pan;
- property panel;
- validation;
- node templates;
- preview/debug mode.

Это уже похоже на mini product внутри продукта.

### If you start with form-based builder

Например:

- список узлов;
- each node has type/config;
- transitions редактируются через select/conditions;
- отдельная схема графа рендерится read-only.

Это гораздо проще.

И я бы именно так и начал.

## Integration Difficulty By Layer

### Backend model

Сложность: **средняя**

Почему:

- Prisma уже есть;
- NestJS модульность уже есть;
- CRUD для workflow definitions добавить несложно.

### Worker runtime

Сложность: **высокая**

Почему:

- текущий worker линейный;
- execution engine придётся фактически писать заново;
- нужно аккуратно совместить с `Run`, `Task`, `TaskStep`, audit и pause/resume.

### UI editor

Сложность: **высокая**

Почему:

- текущий UI императивный и уже довольно насыщенный;
- graph editing в vanilla JS быстро станет дорогим в поддержке;
- потребуется отдельная модель редактора и validation layer.

### Migration of current task logic

Сложность: **средняя-высокая**

Почему:

- жёсткая логика stages зашита в нескольких местах;
- её надо выносить в policy/definition layer;
- нужно сохранить backward compatibility для existing tasks.

## Realistic Complexity Estimate

Если делать аккуратно и без "нарисовали и поехали", то оценка такая.

### MVP 1

Что входит:

- project-level workflow definition;
- фиксированные 4 business stages;
- form-based builder;
- линейные и условные переходы;
- `llm_prompt`, `condition`, `set_task_state`, `finish`;
- без настоящих subagents.

Оценка: **2-4 недели** плотной инженерной работы.

### MVP 2

Добавляется:

- `mcp_tool`;
- `user_input`;
- bounded subagent node;
- execution timeline;
- node-level audit.

Оценка: **+2-4 недели**.

### Full visual builder

Добавляется:

- graph canvas;
- drag/drop;
- node palette;
- versioning UX;
- live debug / replay / validation UX.

Оценка: **ещё +3-6 недель**, иногда больше.

Это грубая оценка для одного сильного инженера при существующем коде.

## Main Risks

### 1. Hardcoded logic leakage

Если оставить часть lifecycle logic в коде, а часть вынести в builder, система станет неочевидной.

Нужно жёстко решить:

- где truth про переходы;
- где truth про node behavior;
- где truth про task stage updates.

### 2. Unsafe configurability

Если дать пользователю "писать что угодно" в branching/expressions/prompts/subagents, можно получить:

- runaway loops;
- неконтролируемые token costs;
- нестабильные flows;
- неотлаживаемые сценарии.

Нужны guardrails:

- max node visits;
- max retries;
- max subagent count;
- max tool calls;
- timeout per node;
- budget per run.

### 3. Debugging difficulty

Workflow builder без нормального execution trace быстро станет "магией".

Сразу нужен:

- node-by-node audit;
- input/output log;
- chosen edge log;
- failure reason log.

### 4. UI cost

Graph editor может легко съесть больше времени, чем сам runtime.

Поэтому лучше начинать не с canvas.

## Best Implementation Strategy

### Phase 1

Вынести текущий hardcoded lifecycle в конфигурационный слой, но без UI-конструктора.

То есть сначала:

- описать current flow как JSON definition;
- научить worker исполнять definition;
- сохранить старое поведение 1 в 1.

### Phase 2

Сделать project-level CRUD для workflow definitions.

### Phase 3

Сделать простой builder без canvas:

- node list;
- transition editor;
- prompt editor;
- condition editor;
- preview graph.

### Phase 4

Добавить advanced nodes:

- `mcp_tool`
- `subagent`
- `merge`
- `user_input`

### Phase 5

Если продукт реально использует это активно, только тогда делать visual graph canvas.

## Recommendation

Да, идти в эту сторону имеет смысл.

Но рекомендую не строить сразу "BPMN для AI-агента".

Лучшее решение для текущего проекта:

- оставить фиксированные верхние `Task.stage`;
- внутри них ввести configurable workflow nodes and transitions;
- сначала сделать engine + JSON definition;
- потом сделать form-based builder;
- canvas UI отложить до подтверждения ценности.

## Verdict

### Feasibility

**Высокая.**

С текущим проектом это совместимо.

### Difficulty

**Средне-высокая**, а если сразу делать полноценный visual graph editor с subagents — **высокая**.

### Strategic value

**Высокая**, потому что это решает ваш реальный продуктовый дефицит:

- текущий слой слишком линейный;
- нужен настраиваемый lifecycle;
- нужен branching;
- нужны узлы для prompt/data/tool/subagent logic.

### Recommended first scope

Не "визуальный BPMN-конструктор", а:

- workflow JSON model;
- engine в worker;
- простой builder;
- fixed top-level task stages.
