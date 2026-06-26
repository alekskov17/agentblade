# Отчет: сверка `AGENT_WEB_ANALYSIS.md` с текущей реализацией

## 1. Краткий вывод

Исходная схема из `AGENT_WEB_ANALYSIS.md` описывает web/server-платформу для агентной разработки с проектами, чатами, ветками, памятью, sandbox runtime и строгой моделью безопасности.

По текущему коду проект уже ушел далеко дальше bootstrap-состояния:

- есть реальная доменная модель в `PostgreSQL/Prisma`;
- есть рабочий `NestJS API`;
- есть `worker`, который обрабатывает run-очередь;
- есть web UI для проектов, чатов, веток, задач, памяти и MCP;
- есть Docker-based локальная среда;
- есть managed MCP adapters и generated MCP servers на уровне проекта.

При этом часть исходной схемы все еще реализована частично или не реализована:

- нет auth/multi-user платформы;
- нет полноценного event-sourced журнала;
- нет real-time стриминга через WebSocket/SSE;
- sandbox-runner пока очень узкий и не является полноценным shell/file executor;
- execution isolation существует на уровне контейнерной схемы, но не как развитый runtime policy engine;
- секция безопасности из анализа пока покрыта только частично.

## 2. Статус по крупным блокам

| Блок из анализа | Статус | Комментарий |
|---|---|---|
| Проекты | Реализовано | Есть `Project`, `Workspace`, настройки модели, policy mode, память проекта |
| Чаты | Реализовано | Есть `Chat`, `Branch`, `Message`, UI и API |
| Ветвление | Реализовано частично | Есть `parentBranchId`, `forkMessageId`, `forkCheckpointId`, но без развитого DAG tooling/UI compare |
| Память проекта | Реализовано частично | Есть `ProjectMemory` и UI, но без отдельного semantic/search слоя |
| Context compression | Реализовано частично | В модели есть поля и настройки, но server-side summarization jobs не выглядят завершенными |
| Runs / orchestrator | Реализовано частично | Есть `Run`, очередь, worker phases, но orchestration еще упрощенная |
| Tool execution | Реализовано частично | MCP интеграция реальна, sandbox execution для shell/dev workflow еще не доведен |
| MCP servers | Реализовано | Есть manual servers, global adapters, generated project servers, catalog/test |
| MCP adapters | Реализовано | Есть registry, runtime endpoint, UI, Portainer/Docker Swarm presets |
| Docker-based execution environment | Реализовано частично | Docker Compose и service split есть, но не per-run sandbox runtime из анализа |
| Security / policy engine | Частично | Есть `policyMode` и runtime separation по сервисам, но не полный enforcement stack |
| Observability / audit | Частично | Есть runs, task audit fields, logs, но не полный audit/event model |
| Auth / multi-tenant | Не реализовано | По текущему коду auth слоя не видно |

## 3. Что уже совпадает с исходной схемой

## 3.1 Доменные сущности

Схема из анализа предлагала сущности:

- `projects`
- `project_memories`
- `chats`
- `chat_branches`
- `messages`
- `runs`
- `execution_environments`
- и т.д.

По коду сейчас реально есть:

- `Project`
- `Workspace`
- `ProjectMemory`
- `Chat`
- `Branch`
- `Message`
- `Run`
- `Task`
- `TaskStep`
- `UserProfile`
- `McpAdapter`

Это значит, что база уже построена не как локальный JSON blob, а как нормальная серверная модель. Это полностью совпадает с направлением исходного анализа.

## 3.2 Проекты как контейнер контекста

В анализе проект трактуется как контейнер:

- памяти;
- workspace;
- политик;
- чатов;
- runtime-настроек.

Сейчас это уже так и работает:

- `Project` хранит model/context/policy настройки;
- `Workspace` отделен в отдельную сущность;
- `ProjectMemory` отделен в отдельную сущность;
- `Chat` и `Branch` привязаны к `Project`;
- `MCP` настройки живут в `projectMemory.preferencesJson`.

## 3.3 Ветки чатов

В анализе была рекомендация хранить ветки как DAG-подобную серверную модель, а не как полную копию всей истории.

Текущая схема ближе именно к этому подходу:

- у `Branch` есть `parentBranchId`;
- есть `forkMessageId`;
- есть `forkCheckpointId`;
- сообщения, run-ы и задачи живут отдельно.

Это не полноценный branch-graph UX, но storage model уже соответствует серверной архитектуре, а не desktop-копированию чатов.

## 3.4 Отдельные backend / worker / sandbox сервисы

В анализе рекомендовалось разделение на:

- Web UI
- API Backend
- Agent Orchestrator
- Execution Runtime
- Persistence Layer

Сейчас по факту это уже примерно выражено так:

- `web` — frontend/UI;
- `api` — `NestJS` backend;
- `worker` — обработчик очереди run-ов;
- `sandbox-runner` — отдельный sandbox-related service;
- `postgres` — persistence;
- `redis` — queue transport;
- `portainer` — локально подключенная интеграция для MCP/infra use case.

## 3.5 MCP как расширяемый execution/tool слой

В исходном анализе прямо не было нынешней конкретной MCP-модели, но она логически хорошо ложится в разделы:

- tool execution;
- integration layer;
- policy-bound runtime tools.

Текущая реализация MCP — это уже один из самых зрелых блоков проекта:

- manual MCP servers на проект;
- global `McpAdapter`;
- generated project MCP servers из attached adapters;
- runtime endpoint `/api/mcp-adapters/:id/runtime`;
- UI catalog/test;
- пресеты `docker-swarm` и `portainer`.

Это важное фактическое развитие проекта по сравнению с исходной схемой.

## 4. Что реализовано частично

## 4.1 Оркестрация agent run

В анализе ожидался более явный orchestrator:

- context builder;
- planner;
- tool executor;
- memory manager;
- summarizer.

Сейчас по коду:

- часть orchestration живет в `worker/worker.js`;
- очередь есть через `Redis`;
- API создает и меняет `Run`;
- run phases и task audit поля уже есть в модели.

Но это пока не выглядит как полностью выделенный orchestration layer с четкими внутренними модулями. Логика еще достаточно собрана в worker-скрипте.

## 4.2 Context compression и memory pipeline

В анализе был многоуровневый pipeline:

- message-level summaries;
- branch-level summaries;
- project memory extraction;
- tool-output reduction.

Сейчас по коду видно:

- у `Project` есть `enableContextCompression`, `uncompressedMessagesCount`;
- у `Branch` есть `shortTermSummary`;
- у `Run` есть snapshot-поля контекста;
- в worker есть сборка memory/profile/task instructions.

Но не видно завершенного отдельного механизма summary jobs, версионируемых summary blocks и semantic memory/embedding слоя.

## 4.3 Sandbox runtime

В анализе sandbox/runtime должен был стать отдельным полноценным execution layer.

Сейчас:

- `sandbox-runner` существует как сервис;
- он умеет healthcheck и path resolution внутри workspace root;
- `docker compose` модель уже отделяет сервисы.

Но это еще не полноценный runtime для:

- shell execution;
- package install;
- controlled network policy;
- per-run isolated environment lifecycle.

То есть architectural slot уже есть, но функционально он пока минимальный.

## 4.4 Security / policy enforcement

В анализе предлагался многоуровневый enforcement:

1. UI
2. API
3. Agent planner
4. Tool executor
5. Runtime sandbox

Сейчас по коду можно уверенно сказать:

- есть `policyMode` на проекте;
- есть read-only/write distinctions у MCP server/adapters;
- есть разделение сервисов и отдельный runtime endpoint;
- есть базовые guardrails в UI и runtime.

Но нет признаков полного policy engine:

- allowlist команд;
- allowlist доменов;
- secret scopes;
- dangerous action approvals на всех слоях;
- полноценного audit trail на каждое опасное действие.

## 5. Что пока не реализовано или явно расходится с исходной схемой

## 5.1 Auth и multi-user платформа

В анализе прямо предполагалась web platform/multi-tenant модель.

В текущем коде auth слоя не видно:

- нет user auth module;
- нет sessions;
- нет RBAC;
- `UserProfile` сейчас это скорее prompt/persona profile, а не identity/auth account.

Это одно из главных отличий между целевой схемой и фактическим состоянием.

## 5.2 Event-sourced история и audit journal

В анализе история должна была быть event-oriented:

- user message;
- assistant message;
- tool request;
- tool result;
- summary event;
- memory update event.

Сейчас storage уже нормализован, но отдельной event model не видно:

- есть `Message`;
- есть `Run`;
- есть task audit text;
- есть MCP catalog/test access.

Но отдельного журнала tool events / branch events / memory mutation events как первого класса пока нет.

## 5.3 Object storage / artifacts layer

В анализе ожидались:

- `artifacts`
- `S3/MinIO`
- большие логи/артефакты вне БД

В текущем коде такого слоя не видно. Артефакты как самостоятельный storage subsystem пока не реализованы.

## 5.4 Semantic memory / vector search

В анализе рекомендовались `pgvector` и semantic memory.

Сейчас в проекте этого слоя не видно:

- нет embeddings pipeline;
- нет vector storage;
- нет retrieval layer для memory search.

## 5.5 Полноценный real-time transport

В анализе рекомендовались `WebSocket` или `SSE`.

По текущему UI:

- есть polling branch scope;
- статусы и runs подтягиваются периодически;
- worker/API связаны через Redis queue.

Явного user-facing real-time streaming слоя пока не видно. Это значит, что проект еще ближе к polling-based MVP, чем к финальной realtime architecture.

## 6. Дополнительные фактические наблюдения по текущему проекту

## 6.1 README отстает от реального состояния

`README.md` все еще описывает проект как bootstrap skeleton.

Это уже не соответствует текущему коду, потому что сейчас реально есть:

- Prisma schema;
- рабочие API modules;
- рабочий UI;
- MCP adapters/runtime;
- Portainer integration;
- queue/worker path.

Это стоит обновить отдельно.

## 6.2 MCP слой стал одним из центральных блоков архитектуры

Изначальный анализ больше концентрировался на shell/files/docker runtime. Реальная реализация пошла в сторону MCP-first расширяемости:

- project-level MCP servers;
- managed adapter registry;
- generated runtime endpoints;
- adapter presets под внешние API.

Это не противоречит анализу, но заметно меняет акцент архитектуры: вместо прямой выдачи агенту сырого shell сначала строится controlled tool surface.

## 6.3 Worker сейчас совмещает orchestration и runtime-интеграцию

`worker/worker.js` сейчас содержит:

- run polling/processing;
- prompt assembly;
- project memory/user profile/task integration;
- MCP tool discovery/calls.

Для MVP это нормально, но для роста проекта стоит позже декомпозировать worker минимум на:

- context builder;
- run executor;
- MCP tool broker;
- response/post-processing layer.

## 7. Практический итог по состоянию проекта

Если сравнивать честно:

- базовая серверная платформа из анализа уже реализована;
- доменная модель ближе к целевой архитектуре, чем к bootstrap;
- execution/security/observability слои пока не доведены до уровня исходной схемы;
- MCP/adapter architecture — это уже сильный фактический блок, которого в анализе еще не было в текущем виде.

То есть проект находится не на этапе "идея", а на этапе:

`рабочий MVP platform core + активное развитие integration/runtime слоя`.

## 8. Что логично делать дальше

Самые логичные следующие архитектурные шаги:

1. Обновить `README.md` под реальное состояние проекта.
2. Вынести отдельный `PROJECT_CONTEXT.md` для быстрых новых чатов.
3. Декомпозировать worker runtime/orchestration.
4. Доделать sandbox-runner до полноценного execution contract.
5. Добавить auth и multi-user baseline.
6. Перейти от polling к streaming updates.
7. Добавить event/audit layer для tool execution и memory mutations.

