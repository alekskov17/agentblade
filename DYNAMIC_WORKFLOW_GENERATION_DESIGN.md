# Dynamic Workflow Generation Design

## Goal

Добавить в платформу второй режим orchestration:

- `static workflow`: заранее созданный project-level lifecycle;
- `dynamic workflow`: workflow, который модель генерирует под конкретную задачу во время выполнения.

Ключевая идея:

- workflow становится не только execution definition, но и runtime artifact;
- один верхнеуровневый platform workflow может анализировать задачу и собирать для нее временный подграф;
- generated workflow живет на уровне `TaskWorkflowExecution`, а не сразу публикуется как reusable project definition.

Это позволяет не поддерживать руками десятки workflow под каждый проект и тип задач, но при этом не терять управляемость рантайма.

## Problem

Сейчас lifecycle definitions задаются на уровне проекта и рассчитаны на широкий класс задач. Это создает ограничения:

- один workflow слишком общий для разных типов задач;
- разные проекты требуют разной глубины анализа, branching и tool usage;
- отдельные workflow под каждый кейс дорого поддерживать;
- даже хороший визуальный builder не снимает необходимость проектировать graph вручную.

Если позволить модели самой строить workflow под задачу, платформа сможет:

- автоматически выбирать нужные node types;
- строить разные маршруты для simple и complex задач;
- включать parallel ветки только когда это действительно нужно;
- использовать MCP, subagents и validation как части runtime-сценария, а не только как фиксированный шаблон.

## Non-Goals

Что не входит в первую версию:

- свободная генерация произвольных скриптов или произвольного кода внутри workflow;
- автоматическая публикация generated workflow как project default;
- nested visual editor для бесконечной вложенности workflows;
- user-defined DSL поверх графа;
- полный BPMN-class orchestration engine.

## High-Level Model

Система получает 3 уровня orchestration:

1. `Platform Workflow`
   Стабильный верхний lifecycle платформы.
2. `Generated Task Workflow`
   Временный graph, собранный под конкретную задачу.
3. `Node Execution`
   Исполнение отдельных шагов generated graph.

Схема:

```mermaid
flowchart TD
  A["Task / User Request"] --> B["Platform Workflow"]
  B --> C["Task Analysis"]
  C --> D{"Need Dynamic Graph?"}
  D -- "No" --> E["Execute Static Project Workflow"]
  D -- "Yes" --> F["Generate Workflow Draft"]
  F --> G["Validate / Normalize / Policy Check"]
  G --> H{"Approved For Execution?"}
  H -- "No" --> I["Fallback Or Ask User"]
  H -- "Yes" --> J["Execute Generated Workflow"]
  J --> K["Persist Execution Trace"]
  K --> L["Optional: Save As Template"]
```

## Core Principle

Dynamic generation должна быть `constrained`, а не свободной.

Модель не должна генерировать произвольную структуру без ограничений. Она должна работать внутри:

- строгой JSON schema;
- whitelist node types;
- whitelist MCP tools;
- execution limits;
- validation rules;
- policy layer;
- fallback path.

## Runtime Modes

### Mode A. Static

Используется текущий project-level workflow definition.

Когда подходит:

- простая задача;
- проект уже имеет качественный workflow;
- нет смысла строить отдельный graph.

### Mode B. Dynamic Ephemeral

Модель генерирует workflow только для текущей задачи.

Свойства:

- graph хранится как runtime artifact execution;
- не становится активным workflow проекта;
- может быть показан в UI;
- может быть переиспользован позднее как template.

### Mode C. Dynamic With Save-As-Template

Generated workflow после успешного run может быть сохранен как reusable definition или template.

Это нужно не в первой фазе, а позже, когда появится каталог удачных паттернов.

## Proposed Architecture

### 1. Meta-Workflow Layer

Нужен верхний orchestration path, который решает:

- идти по static workflow;
- сгенерировать dynamic workflow;
- запросить подтверждение пользователя;
- откатиться на fallback definition.

Минимальный путь:

1. `start`
2. `llm_prompt: classify_task`
3. `condition: simple_or_complex`
4. `generate_workflow`
5. `validate_generated_workflow`
6. `execute_generated_workflow`
7. `finish`

### 2. Workflow Generator

Нужен отдельный generator prompt и service, который строит graph не как answer для пользователя, а как execution plan.

Вход:

- task text;
- project context;
- available node types;
- top-level state map constraints;
- available MCP catalog;
- tool policy;
- max nodes / max branches / max depth.

Выход:

- `graphJson`
- `topLevelStateMapJson`
- generator rationale
- risk flags
- requested approvals

### 3. Workflow Validator

Отдельный валидатор должен проверять:

- schema correctness;
- обязательные node fields;
- допустимые edge conditions;
- один `start`;
- существование `finish`;
- reachable finish path;
- отсутствие dangling edges;
- допустимые циклы;
- лимит на количество nodes;
- лимит на parallel fan-out;
- допустимость MCP tools;
- обязательный validation path перед finish для certain risk levels.

### 4. Policy Layer

Generated workflow должен проходить policy normalization:

- удалить запрещенные node types;
- удалить запрещенные MCP servers/tools;
- проставить safe defaults;
- снизить parallelism при превышении лимитов;
- запрещать dangerous transitions;
- принудительно добавлять `validation_stage` при risky execution.

### 5. Execution Storage

Generated workflow не должен сразу попадать в `TaskWorkflowDefinition`.

Рекомендуемая модель:

- `TaskWorkflowExecution.generatedGraphJson`
- `TaskWorkflowExecution.generatedStateMapJson`
- `TaskWorkflowExecution.generationMode`
- `TaskWorkflowExecution.generatorModel`
- `TaskWorkflowExecution.generatorPromptVersion`
- `TaskWorkflowExecution.generationAuditJson`

Это позволяет:

- воспроизводить execution;
- дебажить ошибки генерации;
- сравнивать generated graphs;
- позже сохранять graph как template.

## New Node Types

Для первой версии dynamic orchestration стоит добавить именно platform-level node types, а не пытаться делать настоящую рекурсию произвольной глубины.

### `generate_workflow`

Задача:

- построить temporary graph под задачу.

Config:

- `mode`: `task_specific` | `repair_existing` | `expand_template`
- `maxNodes`
- `maxParallelBranches`
- `allowedNodeTypes`
- `allowedMcpServers`
- `allowedMcpTools`
- `requireValidationBeforeFinish`
- `requireUserApproval`

Output:

- `generatedWorkflow`
- `generationSummary`
- `generationRisks`

### `validate_generated_workflow`

Задача:

- прогнать schema, graph validation и policy normalization.

Output:

- `generatedWorkflowValidation`
- `normalizedGeneratedWorkflow`

### `execute_generated_workflow`

Задача:

- запустить generated graph как дочерний execution plan.

Config:

- `sourcePath`: путь в runtime context до generated workflow
- `fallbackNodeKey`
- `persistChildTrace`

Output:

- `generatedWorkflowExecutionResult`
- `childExecutionTrace`

### `save_generated_workflow_template`

Не для первой фазы, но полезный следующий шаг.

Задача:

- сохранить generated graph как reusable template или draft definition.

## JSON Contract For Generated Workflow

Минимальный контракт должен быть совместим с существующим engine:

```json
{
  "version": 1,
  "mode": "generated",
  "startNodeKey": "start",
  "nodes": [
    {
      "key": "start",
      "type": "start",
      "label": "Start"
    },
    {
      "key": "locate_component",
      "type": "subagent",
      "label": "Locate component code",
      "stage": "planning",
      "config": {
        "prompt": "Find the most relevant Bitrix component, template, or init hook related to the task.",
        "storeAs": "componentSearch"
      }
    },
    {
      "key": "validate",
      "type": "validation_stage",
      "label": "Validate",
      "stage": "validation",
      "config": {
        "prompt": "Check whether the planned change affects caching, templates, and iblock assumptions."
      }
    },
    {
      "key": "finish",
      "type": "finish",
      "label": "Finish",
      "stage": "done"
    }
  ],
  "edges": [
    { "key": "start-locate", "from": "start", "to": "locate_component" },
    { "key": "locate-validate", "from": "locate_component", "to": "validate" },
    { "key": "validate-finish", "from": "validate", "to": "finish" }
  ],
  "stateMap": {
    "planning": "locate_component",
    "validation": "validate",
    "done": "finish"
  },
  "meta": {
    "generatorVersion": "v1",
    "taskClass": "bitrix_component_change",
    "riskLevel": "medium"
  }
}
```

## Safety Constraints

Dynamic generation без safety-ограничений быстро станет нестабильной.

### Structural Limits

- максимум `N` nodes, например `12` для первой версии;
- максимум `M` parallel branches, например `2`;
- максимум `1` generated workflow на execution в первой фазе;
- запрет на бесконечную вложенность generated workflows;
- запрещать self-loop и uncontrolled cycles по умолчанию.

### Tool Limits

- MCP calls только из allowlist;
- write-capable tools только если project policy разрешает;
- optional approval для dangerous MCP tools;
- subagents лимитировать по количеству и бюджету.

### State Limits

- generated workflow не может вводить новые top-level task states;
- разрешены только:
  - `planning`
  - `execution`
  - `validation`
  - `done`
  - system statuses `blocked`, `paused`, `failed`

### Validation Rules

- для risky tasks обязателен `validation_stage` перед `finish`;
- для ambiguous tasks обязателен `user_input` path;
- для MCP write operations обязателен explicit confirmation path или policy allow.

## How It Fits The Current Project

Текущая архитектура уже дает хорошие точки расширения:

- есть project-level workflow definitions;
- есть visual builder;
- есть worker runtime;
- есть MCP catalog and policy direction;
- есть subagents;
- есть task state model.

Поэтому dynamic workflow generation лучше добавлять как надстройку, а не переписывать runtime заново.

### Existing parts to reuse

- `TaskWorkflowExecution`
- текущий graph schema
- existing node handlers
- builder inspector and validation
- MCP catalogs
- task state audit

### New parts to add

- workflow generator service
- generated workflow validator
- generated workflow persistence fields
- child execution orchestration
- UI preview for generated graph

## Backend Changes

### API

Новые endpoint-ы или service actions:

- `POST /task-workflows/generate-preview`
  Генерация preview graph без выполнения.
- `POST /task-workflows/executions/:id/generate`
  Генерация workflow для конкретного execution.
- `POST /task-workflows/executions/:id/approve-generated`
  Явное подтверждение generated graph, если нужен approval.
- `POST /task-workflows/executions/:id/save-generated-template`
  Сохранение generated graph как reusable template.

### Data Model

Минимальное расширение `TaskWorkflowExecution`:

- `generationMode`
- `generatedGraphJson`
- `generatedStateMapJson`
- `generatedGraphStatus`
- `generationAuditJson`
- `generatedFromNodeKey`
- `parentExecutionId` при необходимости child execution trace

Отдельная таблица нужна только если generated graph-ы станут крупными и их нужно будет версионировать независимо.

## Worker Changes

### Generator service

Нужен отдельный модуль:

- `workflow-generator.js`

Ответственность:

- собрать prompt для генерации graph;
- передать context;
- получить JSON;
- прогнать normalize + validate;
- вернуть safe generated workflow.

### Executor changes

Нужны новые handler-ы:

- `generate_workflow`
- `validate_generated_workflow`
- `execute_generated_workflow`

### Fallback

Если generated workflow:

- невалиден;
- превысил policy;
- не получил approval;
- упал на старте;

то executor должен:

- перейти в fallback node;
- либо вернуться в static path;
- либо запросить user input;
- но не оставлять execution в подвешенном состоянии.

## UI Changes

### Builder

Visual builder должен поддержать platform-level nodes:

- `Generate Workflow`
- `Validate Generated Workflow`
- `Execute Generated Workflow`

Для `generate_workflow` inspector должен уметь настраивать:

- limits
- allowed node types
- allowed MCP servers/tools
- approval requirement

### Runtime View

Нужен runtime экран generated graph:

- показать сгенерированный graph;
- показать normalization warnings;
- показать why graph was generated;
- показать approval state;
- показать child execution trace.

### Save-As-Template

Позже полезно добавить:

- `Save generated workflow as template`
- `Compare with existing workflow`

## Example Meta-Workflow For Bitrix Project

Верхний workflow для общего PHP/Bitrix-проекта может быть таким:

1. `start`
2. `llm_prompt: classify_task`
3. `condition: use_static_or_dynamic`
4. `generate_workflow`
5. `validate_generated_workflow`
6. `condition: approval_required`
7. `user_input`
8. `execute_generated_workflow`
9. `validation_stage`
10. `finish`

Логика:

- простые задачи идут по static path;
- сложные Bitrix-задачи получают generated graph;
- risky generated graph требует approval;
- execution trace хранит и meta-workflow, и generated child graph.

## Recommended Implementation Strategy

Внедрять это нужно поэтапно.

## Phase 1. Contracts And Boundaries

### Objective

Зафиксировать execution model и ограничения dynamic generation.

### Tasks

- описать JSON schema generated workflow;
- зафиксировать allowed node types;
- зафиксировать policy limits;
- определить storage model в `TaskWorkflowExecution`;
- определить fallback behavior.

### Exit Criteria

- есть design doc;
- есть schema draft;
- понятно, как generated graph хранится и валидируется.

## Phase 2. Validation And Storage

### Objective

Добавить backend-подготовку без включения генерации в runtime.

### Tasks

- расширить Prisma schema для generated workflow fields;
- добавить backend validator и normalizer;
- добавить service для `generate-preview`;
- покрыть tests на schema и policy validation.

### Exit Criteria

- API умеет принять graph и сказать, валиден ли он;
- generated workflow можно сохранить как execution artifact.

## Phase 3. Offline Generator Preview

### Objective

Научить систему строить preview graph без выполнения.

### Tasks

- реализовать `workflow-generator` service;
- подключить model prompt для graph generation;
- добавить endpoint preview generation;
- добавить UI preview generated workflow.

### Exit Criteria

- по задаче можно получить generated graph preview;
- preview проходит validation;
- UI показывает graph и warnings.

## Phase 4. Runtime Nodes

### Objective

Подключить generated workflow к worker runtime.

### Tasks

- добавить node handlers:
  - `generate_workflow`
  - `validate_generated_workflow`
  - `execute_generated_workflow`
- сохранить generated graph в execution;
- поддержать child execution trace;
- реализовать fallback path.

### Exit Criteria

- workflow executor может сгенерировать и исполнить dynamic graph;
- trace сохраняется;
- failure не ломает основной run.

## Phase 5. Approval And Policy Hardening

### Objective

Сделать generated workflow контролируемым для risky paths.

### Tasks

- approval flow для risky graphs;
- per-tool / per-server MCP allowlist;
- policy for write-capable tools;
- limits for subagents and branch fan-out;
- audit logs for generation and execution.

### Exit Criteria

- risky graphs не стартуют без required approval;
- все dangerous calls видны в audit.

## Phase 6. Builder Integration

### Objective

Добавить поддержку meta-workflow nodes в visual builder.

### Tasks

- добавить новые node types в React builder;
- typed forms для generation policy;
- validation rules в inspector и canvas;
- runtime preview panel generated graph.

### Exit Criteria

- platform workflow с dynamic generation можно собрать через UI;
- generated graph виден пользователю.

## Phase 7. Template Learning Layer

### Objective

Переиспользовать удачные generated workflow.

### Tasks

- `save as template`;
- template catalog;
- compare generated graph vs saved template;
- optional template suggestion by task type.

### Exit Criteria

- удачные generated graphs можно превращать в reusable assets;
- уменьшается необходимость вручную проектировать workflows.

## Recommended First Slice

Самый прагматичный первый slice:

1. не трогать current static execution path;
2. сделать `generate-preview` API;
3. добавить validator + normalizer;
4. добавить `generate_workflow` node type в schema и UI;
5. только потом подключать `execute_generated_workflow`.

Причина:

- это дает быструю валидацию идеи;
- не ломает worker;
- позволяет смотреть качество generated graphs до runtime integration.

## Decision

Для этого проекта dynamic workflow generation имеет смысл.

Но правильная реализация не должна быть "модель свободно строит любой graph".

Правильная реализация:

- constrained generation;
- generated graph как execution artifact;
- strict validation and policy layer;
- fallback to static path;
- постепенное включение через preview и approval.
