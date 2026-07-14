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

## External RAG REST For IDE

Для внешней browser IDE есть отдельный REST-контур поверх RAG.

Полная документация по подключению IDE:

- [RAG_REST_API.md](/Users/aleksandr/ai_projects/ai_web_server_agent/RAG_REST_API.md)

Основные endpoints:

- `POST /api/rag/external/projects/upsert`
- `POST /api/rag/external/projects/:projectId/files`
- `POST /api/rag/external/projects/:projectId/files/batch`
- `POST /api/rag/external/projects/:projectId/files/deleted`
- `POST /api/rag/external/projects/:projectId/search`
- `GET /api/rag/projects`
- `POST /api/rag/projects/:projectId/external-auth`
- `POST /api/rag/projects/:projectId/external-auth/regenerate`
- `DELETE /api/rag/projects/:projectId/external-auth`

Модель работы:

- IDE регистрирует внешний проект через `upsert`
- получает `projectId` и `sourceId`
- отправляет изменения либо по одному файлу, либо батчами
- сервер сам делает chunking, embeddings и upsert в индекс
- поиск идёт по `projectId`

Безопасность:

- для внешних RAG endpoints можно включить API key через `RAG_EXTERNAL_API_KEY`
- имя заголовка задаётся через `RAG_EXTERNAL_API_KEY_HEADER`
- по умолчанию используется `x-rag-api-key`
- `upsert` использует bootstrap key
- project-scoped endpoints используют отдельный ключ проекта в заголовке `x-rag-project-key`
- ключ проекта передаётся при `upsert` как `projectApiKey` и хранится на сервере только в SHA-256 hash виде

Адаптеры уже используются для:

- `docker-swarm`
- `portainer`

## Локальный запуск

### Локальная модель через LM Studio

Worker поддерживает LM Studio через OpenAI-compatible API. В LM Studio нужно
загрузить модель и запустить Local Server с доступом из локальной сети. Для
проекта в `Project Settings` задайте:

- Model: точный id из `GET /v1/models`, например `qwen/qwen3.5-9b`;
- API Provider: `lmstudio`;
- API Base URL: `http://host.docker.internal:1234/v1`;
- API Key: можно оставить пустым.

Настройка хранится на уровне проекта, поэтому локальные и облачные модели можно
использовать параллельно в разных проектах. Worker обращается к LM Studio через
`/v1/responses`; MCP-инструменты по-прежнему исполняются самим worker.

### Локальная модель через Ollama

В `Project Settings` выберите провайдер `ollama`. Для текущего локального сервера:

- Model: `qwen2.5-coder:1.5b`;
- API Base URL: `http://192.168.1.62:11434/api/`;
- API Key: пустой;
- Context window: `8192` (модель поддерживает до `32768`);
- Temperature: `0.2` для задач программирования.

При выборе провайдера Ollama UI автоматически подставляет модель и адрес. Worker
использует нативный `/api/chat`, поэтому параметры context window, max output
tokens, temperature, top-p, top-k, repeat penalty и seed реально передаются в
Ollama. Для production замените `OLLAMA_LLM_BASE_URL` или адрес в настройках проекта.

1. Поднять окружение:

```bash
docker compose up --build
```

2. Открыть UI:

- [http://localhost:3000](http://localhost:3000)

3. Проверить API:

- [http://localhost:4000/api/health](http://localhost:4000/api/health)

Для больших batch-запросов RAG из IDE можно увеличить лимит тела запроса:

- `API_BODY_LIMIT=25mb`

Для ускорения/качества эмбеддингов можно переключить провайдер:

- `RAG_EMBEDDING_PROVIDER=ollama` для локальной модели
- `RAG_EMBEDDING_PROVIDER=openai` для OpenAI embeddings
- при `RAG_EMBEDDING_PROVIDER=ollama` используйте `OLLAMA_EMBEDDING_MODEL=nomic-embed-text`
- при OpenAI задайте `OPENAI_API_KEY`
- при `RAG_EMBEDDING_PROVIDER=openai` используйте `OPENAI_EMBEDDING_MODEL=text-embedding-3-small`
- текущая схема БД использует `vector(768)`, поэтому `OPENAI_EMBEDDING_DIMENSIONS=768`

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
