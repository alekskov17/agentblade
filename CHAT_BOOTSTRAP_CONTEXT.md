Этот проект — web/server AI-agent platform на Docker Compose.
Основные сервисы: `web`, `api`, `worker`, `sandbox-runner`, `postgres`, `redis`, `portainer`.
`web` — UI в `web/public/js/*`, `api` — `NestJS` backend, `worker` — обработка run-ов и MCP runtime client.
Главная схема данных в `api/prisma/schema.prisma`.
Ключевые сущности: `Project`, `Workspace`, `ProjectMemory`, `Chat`, `Branch`, `Message`, `Run`, `Task`, `TaskStep`, `UserProfile`, `McpAdapter`.
Проект уже реализует project memory, chats, branches, tasks, runs и MCP management UI.
Есть manual MCP servers на уровне проекта.
Есть global MCP adapters и generated project MCP servers из attached adapters.
Managed MCP runtime endpoint: `/api/mcp-adapters/:id/runtime`.
Сейчас особенно важен MCP слой: `api/src/mcp/*`, `api/src/mcp-adapters/*`, `worker/mcp-runtime.js`, UI в `web/public/js/render.js` и `actions.js`.
Поддержаны adapter presets `docker-swarm` и `portainer`.
UI обновляет состояние в основном через polling, не через полноценный realtime streaming.
`sandbox-runner` пока минимальный и не является полным shell runtime.
Auth/multi-user, полный security policy engine и semantic memory пока не завершены.
Для быстрого входа читать: `PROJECT_CONTEXT.md`, `AGENT_WEB_IMPLEMENTATION_REPORT.md`, `api/prisma/schema.prisma`, `docker-compose.yml`.
