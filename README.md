# ai_web_server_agent

Web/server платформа для AI-агента разработки, вдохновленная `ai_manager`.

## Что уже реализовано

Сейчас это не bootstrap-скелет, а рабочий MVP core:

- `web` UI для проектов, чатов, веток, задач, run-ов и MCP;
- `api` на `NestJS` + `Prisma`;
- `worker` для обработки run-очереди;
- `postgres` как основная БД;
- `redis` для очереди run-ов;
- `sandbox-runner` как отдельный sandbox-oriented service;
- project memory, user profiles, branches, tasks;
- project-level MCP servers;
- global MCP adapters;
- generated MCP servers из attached adapters;
- managed MCP runtime endpoints;
- интеграции `docker-swarm` и `portainer`.

## Сервисы

`docker-compose.yml` поднимает:

- `web` — browser UI на `http://localhost:3000`
- `api` — backend API на `http://localhost:4000/api`
- `worker` — обработчик run-ов и MCP runtime client
- `sandbox-runner` — sandbox service на `http://localhost:4010`
- `postgres` — PostgreSQL
- `redis` — Redis
- `portainer` — локальный Portainer CE на `https://localhost:9443`

## Структура проекта

### Frontend

- [web/public/index.html](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/index.html)
- [web/public/js/app.js](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/js/app.js)
- [web/public/js/actions.js](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/js/actions.js)
- [web/public/js/render.js](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/js/render.js)
- [web/public/styles.css](/Users/aleksandr/ai_projects/ai_web_server_agent/web/public/styles.css)

### Backend

- [api/src/app.module.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/app.module.ts)
- [api/prisma/schema.prisma](/Users/aleksandr/ai_projects/ai_web_server_agent/api/prisma/schema.prisma)
- [api/src/projects/projects.service.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/projects/projects.service.ts)
- [api/src/mcp/mcp.service.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/mcp/mcp.service.ts)
- [api/src/mcp-adapters/mcp-adapter-runtime.service.ts](/Users/aleksandr/ai_projects/ai_web_server_agent/api/src/mcp-adapters/mcp-adapter-runtime.service.ts)

### Worker

- [worker/worker.js](/Users/aleksandr/ai_projects/ai_web_server_agent/worker/worker.js)
- [worker/mcp-runtime.js](/Users/aleksandr/ai_projects/ai_web_server_agent/worker/mcp-runtime.js)

### Sandbox

- [docker/sandbox-runner/server.js](/Users/aleksandr/ai_projects/ai_web_server_agent/docker/sandbox-runner/server.js)

## Главные сущности

Схема БД уже включает:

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

См. [api/prisma/schema.prisma](/Users/aleksandr/ai_projects/ai_web_server_agent/api/prisma/schema.prisma).

## MCP слой

Один из центральных блоков проекта.

Есть:

- manual MCP servers на уровне проекта;
- global MCP adapters;
- generated project MCP servers для attached adapters;
- catalog/test API;
- managed runtime endpoint:
  - `/api/mcp-adapters/:id/runtime`

Поддерживаются:

- `stdio`
- `streamable_http`
- `sse`

Адаптеры уже используются для:

- `docker-swarm`
- `portainer`

## Локальный запуск

1. Поднять окружение:

```bash
docker compose up --build
```

2. Открыть UI:

- [http://localhost:3000](http://localhost:3000)

3. Проверить API:

- [http://localhost:4000/api/health](http://localhost:4000/api/health)

4. Проверить sandbox:

- [http://localhost:4010/health](http://localhost:4010/health)

5. Открыть Portainer:

- [https://localhost:9443](https://localhost:9443)

Локальные учетные данные Portainer, если не менялись:

- login: `admin`
- password: `Portainer123!`

## Текущее состояние архитектуры

Уже готово:

- server-side data model;
- API modules;
- worker queue flow;
- branch/task/run model;
- MCP adapters/runtime/UI.

Еще не завершено:

- auth и multi-user слой;
- полноценный realtime streaming вместо polling;
- развитый sandbox execution contract;
- полный security/policy engine;
- artifact/object storage;
- semantic memory / vector retrieval.

## Полезные документы

- [AGENT_WEB_ANALYSIS.md](/Users/aleksandr/ai_projects/ai_web_server_agent/AGENT_WEB_ANALYSIS.md)
- [AGENT_WEB_IMPLEMENTATION_REPORT.md](/Users/aleksandr/ai_projects/ai_web_server_agent/AGENT_WEB_IMPLEMENTATION_REPORT.md)
- [PROJECT_CONTEXT.md](/Users/aleksandr/ai_projects/ai_web_server_agent/PROJECT_CONTEXT.md)
- [CHAT_BOOTSTRAP_CONTEXT.md](/Users/aleksandr/ai_projects/ai_web_server_agent/CHAT_BOOTSTRAP_CONTEXT.md)

