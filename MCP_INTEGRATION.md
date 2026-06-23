# MCP Integration Notes

## Что уже добавлено

- В настройках проекта теперь можно хранить список MCP-серверов в `projectMemory.preferencesJson.mcpServers`.
- API умеет:
  - показывать список MCP-серверов проекта: `GET /api/projects/:projectId/mcp/servers`
  - проверять подключение: `POST /api/projects/:projectId/mcp/servers/:serverName/test`
  - получать каталог сервера: `GET /api/projects/:projectId/mcp/servers/:serverName/catalog`
- Для подключения используется официальный TypeScript SDK `@modelcontextprotocol/sdk`.

## Поддержанные transport-ы

- `stdio`
- `streamable_http`
- `sse`

По умолчанию write-capable MCP tools считаются запрещёнными.
В текущей реализации они не попадут в planner и не будут вызваны, пока у сервера явно не выставлен `allowWriteTools: true`.

Пример конфига:

```json
[
  {
    "name": "filesystem",
    "transport": "stdio",
    "command": "npx",
    "args": ["-y", "@modelcontextprotocol/server-filesystem", "/workspaces/demo"],
    "enabled": true,
    "allowWriteTools": false,
    "timeoutMs": 10000
  },
  {
    "name": "github",
    "transport": "streamable_http",
    "url": "https://example.com/mcp",
    "headers": {
      "Authorization": "Bearer TOKEN"
    },
    "enabled": true,
    "allowWriteTools": false,
    "timeoutMs": 10000
  }
]
```

## Как это встраивается в текущий проект

Сейчас лучший путь такой:

1. `web` сохраняет MCP-конфиг в настройках проекта.
2. `api` валидирует и нормализует конфиг.
3. `worker` берёт этот конфиг из проекта и на время `run` открывает MCP-клиенты.
4. MCP tools/resources/prompts попадают в tool-dispatcher run-а, а не в UI напрямую.

## Почему это подходит вашей архитектуре

- У вас уже есть чёткое разделение `web -> api -> worker -> sandbox`.
- MCP логичнее жить рядом с orchestration-слоем, а не внутри фронта.
- Для MVP удобно держать конфиг на уровне проекта, потому что у проекта уже есть `apiSettings`, память и policy.
- Подключение "по запросу" лучше, чем постоянные long-lived соединения в API: меньше утечек состояния и проще дебажить.

## Что рекомендую следующим шагом

Следующий практический этап:

1. Добавить per-tool allowlist по проекту.
2. Добавить approval flow для write-capable MCP tools.
3. На уровне `run` логировать:
   - какой MCP-сервер использовался
   - какой tool был вызван
   - аргументы
   - результат / ошибку
4. Добавить более явный UI для управления MCP-серверами вместо raw JSON.

## Важное ограничение

Сейчас интеграция даёт:

- хранение конфигурации
- проверку соединения
- чтение каталога tools/resources/prompts
- базовый tool-calling из `worker` для read-only MCP tools

Но пока ещё не даёт:

- approval layer для опасных MCP tools
- секреты в зашифрованном хранилище
- per-tool allowlist и более строгую policy-модель

То есть это правильный integration slice для MVP, но не финальная production-модель.
