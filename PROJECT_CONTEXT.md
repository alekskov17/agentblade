# PROJECT_CONTEXT

## 1. Что это за проект

`ai_web_server_agent` — это web/server-платформа агентной разработки.

Текущий вектор проекта:

- проекты;
- чаты и ветки;
- память проекта;
- задачи и run-ы;
- worker-обработка;
- MCP servers на уровне проекта;
- global MCP adapters;
- managed MCP runtime endpoints для внешних API.

Проект уже не bootstrap-скелет. Это рабочий MVP core с активным развитием integration/runtime слоя.

## 2. Главные сервисы

## 2.1 `web`

Путь:

- `web/public/index.html`
- `web/public/js/*`
- `web/public/styles.css`

Роль:

- основной UI;
- рендер проектов, чатов, веток, задач, run-ов;
- slide panels для memory, profiles, MCP servers, MCP adapters;
- polling состояния через API.

Ключевые файлы:

- [web/public/js/app.js](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/js/app.js) — bootstrap клиента
- [web/public/js/actions.js](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/js/actions.js) — UI actions и API calls
- [web/public/js/render.js](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/js/render.js) — отрисовка экранов и slide panels
- [web/public/js/state.js](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/js/state.js) — клиентское состояние и `apiBaseUrl`

## 2.2 `api`

Путь:

- `api/src/*`
- `api/prisma/schema.prisma`

Роль:

- основной backend на `NestJS`;
- CRUD и orchestration API для проектов, чатов, веток, сообщений, задач, run-ов;
- MCP catalog/test endpoints;
- managed MCP adapter runtime.

Ключевые модули:

- `projects`
- `chats`
- `branches`
- `messages`
- `tasks`
- `runs`
- `user-profiles`
- `mcp`
- `mcp-adapters`
- `queue`

Главный модуль:

- [api/src/app.module.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/app.module.ts)

## 2.3 `worker`

Путь:

- `worker/worker.js`
- `worker/mcp-runtime.js`

Роль:

- забирает run jobs из `Redis`;
- собирает prompt context;
- работает с project memory / user profile / task state;
- умеет подключаться к MCP servers проекта и вызывать MCP tools.

Важно:

- сейчас worker еще довольно монолитный;
- orchestration и runtime-интеграция собраны в одном слое.

## 2.4 `sandbox-runner`

Путь:

- `docker/sandbox-runner/server.js`

Роль сейчас:

- отдельный sandbox service;
- healthcheck;
- безопасное разрешение путей внутри workspace root.

Важно:

- это пока не полноценный shell/file runtime;
- это заготовка и архитектурный слот под execution sandbox.

## 2.5 Инфраструктурные сервисы

- `postgres` — основная БД
- `redis` — очередь run-ов
- `portainer` — локально поднятая интеграция для Portainer API

Файл запуска:

- [docker-compose.yml](/Users/aleksandr/ai_projects/ai_web_server_agent/docker-compose.yml)

## 3. Главная доменная модель

Смотреть:

- [api/prisma/schema.prisma](/Users/aleksandr/ai_projects/ai_web_server_agent/api/prisma/schema.prisma)

Ключевые сущности:

- `Project`
- `Workspace`
- `ProjectMemory`
- `UserProfile`
- `Chat`
- `Branch`
- `Message`
- `Run`
- `Task`
- `TaskStep`
- `McpAdapter`

Коротко по смыслу:

- `Project` — контейнер настроек, памяти, workspace и чатов
- `Workspace` — runtime/storage описание рабочего пространства проекта
- `ProjectMemory` — profile/preferences/knowledge/decisions проекта
- `UserProfile` — персонализация поведения агента
- `Chat` — логическая переписка внутри проекта
- `Branch` — ветка чата с parent/fork metadata
- `Message` — сообщения ветки
- `Run` — отдельный запуск агента
- `Task` / `TaskStep` — задача и пошаговое состояние выполнения
- `McpAdapter` — global managed adapter для внешнего API

## 4. Как сейчас устроен поток данных

## 4.1 Базовый user flow

1. Пользователь выбирает проект в UI.
2. UI загружает project scope, chats, branches, messages, runs, tasks.
3. Пользователь создает сообщение или run.
4. API создает `Run` и кладет job в `Redis`.
5. `worker` забирает job.
6. `worker` собирает контекст из:
   - проекта
   - project memory
   - user profile
   - branch history
   - task state
   - MCP environment
7. `worker` обновляет состояние run/task/message через API.
8. UI подтягивает изменения polling-механикой.

## 4.2 MCP flow

Есть два типа MCP подключения:

1. `manual project MCP servers`
2. `generated servers` из attached global adapters

Текущее правило:

- global adapter хранится в `mcp_adapters`
- project attachment хранится в `projectMemory.preferencesJson.mcpAdapterIds`
- из attached adapter API строит generated MCP server и добавляет его в `mcpServersGenerated`
- итоговый список доступных project MCP servers складывается в `mcpServers`

## 5. MCP архитектура в проекте

## 5.1 Manual MCP servers

Пользователь может добавить MCP server прямо в настройки проекта:

- `stdio`
- `streamable_http`
- `sse`

Эти записи живут в:

- `projectMemory.preferencesJson.mcpServersManual`

## 5.2 Global MCP adapters

Это отдельный registry адаптеров, не привязанный жестко к одному проекту.

Сейчас уже есть поддержка:

- `docker-swarm`
- `portainer`
- generic kinds (`openapi`, `rest-manual`, `graphql`)

Файлы:

- [api/src/mcp-adapters/mcp-adapters.service.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/mcp-adapters/mcp-adapters.service.ts)
- [api/src/mcp-adapters/mcp-adapter-runtime.service.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/mcp-adapters/mcp-adapter-runtime.service.ts)

## 5.3 Generated project MCP servers

Если adapter attached к проекту, API генерирует project MCP server вида:

- name: `adapter-<adapter-name>`
- transport: `streamable_http`
- url: `/api/mcp-adapters/:id/runtime`

Это делается в:

- [api/src/projects/projects.service.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/projects/projects.service.ts)

## 5.4 Runtime endpoint

Managed runtime endpoint:

- `GET/POST/DELETE /api/mcp-adapters/:id/runtime`

Через него adapter превращается в MCP server.

## 5.5 Portainer status

Сейчас в проекте есть отдельная интеграция `portainer`:

- настройки URL / environment / TLS / auth mode;
- Portainer tools в runtime;
- Docker gateway через Portainer endpoint.

## 6. UI структура

## 6.1 Основные области UI

В `index.html` layout такой:

- `topbar`
- `sidebar`
- `chat-column`
- `status-column`
- `slide-panel`
- `modal`

## 6.2 Что где открывается

- `Project Setup` — детали проекта
- `Project Workspace` — files / profiles / memory / tasks
- `Chats` — список чатов проекта
- `Branches` — ветки выбранного чата
- `Project Chat` — основная переписка
- `Execution Timeline` — run-ы
- `Manage MCP adapters` — topbar кнопка
- `Manage MCP servers` — кнопка у composer

## 7. Важные технические ограничения

## 7.1 Это все еще MVP

Нужно помнить:

- auth нет;
- realtime streaming нет;
- polling еще основной способ обновления UI;
- sandbox-runner пока минимальный;
- security/policy engine неполный;
- worker orchestration еще не разложен по отдельным слоям.

## 7.2 README устарел

`README.md` описывает проект слишком ранней стадией. Для актуального контекста лучше опираться на:

- этот `PROJECT_CONTEXT.md`
- `AGENT_WEB_IMPLEMENTATION_REPORT.md`
- `api/prisma/schema.prisma`
- `docker-compose.yml`

## 8. Короткий контекст для новых чатов

Ниже блок, который можно быстро вставлять в новый чат как стартовый контекст.

### Краткий контекст

Этот проект — web/server агентная платформа на Docker Compose.  
Сервисы: `web` (чистый browser UI), `api` (`NestJS` + `Prisma`), `worker` (run processing + MCP client runtime), `sandbox-runner` (пока минимальный sandbox service), `postgres`, `redis`, `portainer`.  
Главные сущности БД: `Project`, `Workspace`, `ProjectMemory`, `Chat`, `Branch`, `Message`, `Run`, `Task`, `TaskStep`, `UserProfile`, `McpAdapter`.  
В проекте уже реализованы project-level MCP servers, global MCP adapters и generated MCP servers из attached adapters.  
MCP слой сейчас один из центральных: manual MCP servers + managed adapters (`docker-swarm`, `portainer`) + runtime endpoint `/api/mcp-adapters/:id/runtime`.  
UI живет в `web/public/js/*`, backend в `api/src/*`, worker логика в `worker/worker.js`, schema в `api/prisma/schema.prisma`.  
Проект уже рабочий как MVP, но auth, полноценный realtime streaming, полный sandbox execution и развитый security/policy engine еще не завершены.

## 9. Что полезно читать в первую очередь

1. [PROJECT_CONTEXT.md](/Users/aleksandr/ai_projects/ai_web_server_agent/PROJECT_CONTEXT.md)
2. [AGENT_WEB_IMPLEMENTATION_REPORT.md](/Users/aleksandr/ai_projects/ai_web_server_agent/AGENT_WEB_IMPLEMENTATION_REPORT.md)
3. [api/prisma/schema.prisma](/Users/aleksandr/ai_projects/ai_web_server_agent/api/prisma/schema.prisma)
4. [docker-compose.yml](/Users/aleksandr/ai_projects/ai_web_server_agent/docker-compose.yml)
5. [web/public/js/render.js](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/js/render.js)
6. [web/public/js/actions.js](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/js/actions.js)
7. [api/src/projects/projects.service.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/projects/projects.service.ts)
8. [api/src/mcp-adapters/mcp-adapter-runtime.service.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/mcp-adapters/mcp-adapter-runtime.service.ts)

