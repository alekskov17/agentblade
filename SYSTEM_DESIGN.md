# System Design: Web Agent Platform

## 1. Цель

Этот документ превращает [MVP_SPEC.md](/Users/aleksandr/ai_projects/ai_web_server_agent/MVP_SPEC.md) в техническую архитектуру системы.

Ключевое ограничение:

- разработка идёт в Docker;
- web UI агента тоже работает в Docker;
- backend и worker тоже работают в Docker;
- агент не должен выполнять опасные команды внутри контейнера самого приложения.

То есть система должна быть `container-first`, но при этом иметь отдельный execution boundary.

## 2. Архитектурный принцип

Платформа делится на 3 слоя:

1. `Application Layer`
2. `Agent Orchestration Layer`
3. `Execution Layer`

### `Application Layer`

Содержит:

- web UI;
- API backend;
- auth;
- project/chat/memory CRUD;
- streaming gateway.

### `Agent Orchestration Layer`

Содержит:

- context builder;
- run planner;
- memory manager;
- tool dispatcher;
- summarization jobs.

### `Execution Layer`

Содержит:

- sandbox runtime;
- file execution boundary;
- shell commands;
- dependency installation;
- Docker-backed task containers.

Главная идея:

- UI и backend можно перезапускать и разрабатывать как обычное web-приложение;
- execution слой живёт отдельно и не должен иметь прямого влияния на контейнеры приложения.

## 3. Контейнерная модель разработки

## 3.1 Dev topology

В локальной разработке поднимаются такие контейнеры:

- `web`
- `api`
- `worker`
- `postgres`
- `redis`
- `sandbox-runner` или набор disposable task containers

Опционально:

- `minio`
- `reverse-proxy`

## 3.2 Зачем это разделение

### `web`

- Next.js UI;
- только фронтенд и websocket client logic;
- не исполняет agent tasks.

### `api`

- REST/WebSocket API;
- аутентификация;
- работа с БД;
- постановка задач воркеру;
- не исполняет shell-команды проекта.

### `worker`

- оркеструет agent runs;
- вызывает модель;
- запускает tools;
- создаёт execution sessions;
- может инициировать disposable sandbox containers.

### `sandbox-runner`

- исполняет shell/file tasks;
- работает в изолированной среде;
- имеет доступ только к project workspace и ограниченному runtime;
- может быть отдельным сервисом или одноразовыми контейнерами.

## 3.3 Анти-паттерн, которого нужно избежать

Нельзя делать так:

- `api` контейнер одновременно обслуживает HTTP и исполняет shell-команды;
- `web` или `api` контейнер получают прямой доступ к проектным процессам;
- агент пишет и ставит зависимости внутри того же контейнера, где работает приложение.

Это опасно из-за:

- нестабильности dev-среды;
- поломки node_modules/runtime приложения;
- смешивания системных зависимостей продукта и проекта пользователя;
- плохой изоляции безопасности.

## 4. High-Level схема

```mermaid
flowchart LR
  U["Browser User"] --> W["Web UI (Next.js)"]
  W --> A["API Backend"]
  A --> P["PostgreSQL"]
  A --> R["Redis / Queue"]
  A --> O["Object Storage"]
  A --> K["Worker"]
  K --> M["LLM Provider"]
  K --> S["Sandbox Runtime"]
  S --> X["Project Workspace Volume"]
  S --> D["Disposable Task Container"]
```

## 5. Основные потоки

## 5.1 Поток сообщения

1. Пользователь открывает веб UI.
2. Отправляет сообщение в чат.
3. `web` посылает запрос в `api`.
4. `api` создаёт `run` и ставит job в очередь.
5. `worker` забирает job.
6. `worker` строит контекст.
7. `worker` вызывает модель.
8. Если модель требует tool execution, `worker` обращается в `sandbox runtime`.
9. Промежуточные события стримятся через `api` в `web`.
10. Результат сохраняется в БД.

## 5.2 Поток file operation

1. Агент или пользователь инициирует чтение/запись файла.
2. `api` или `worker` проверяет policy.
3. Запрос отправляется в `sandbox runtime`.
4. Runtime работает только в пределах project workspace.
5. Результат возвращается и логируется.

## 5.3 Поток command execution

1. Агент хочет выполнить команду.
2. `worker` проверяет policy и run mode.
3. Создаётся execution session.
4. Команда запускается в sandbox container.
5. stdout/stderr стримится обратно.
6. exit code, время и output сохраняются.

## 6. Workspace design

## 6.1 Workspace как серверная сущность

Вместо `projectDirectoryPath` из `ai_manager` здесь используется `workspace`.

Workspace содержит:

- `id`
- `project_id`
- `root_path` или volume reference
- `runtime_profile`
- `status`
- `created_at`

## 6.2 Где живут файлы

На MVP уровне есть 2 разумных варианта:

### Вариант A. bind mount из host-директории

Плюсы:

- простой dev setup;
- легко смотреть файлы с хоста;
- удобно для локальной разработки.

Минусы:

- слабее изоляция;
- больше риск неконтролируемого доступа.

### Вариант B. named Docker volume

Плюсы:

- чище изоляция;
- меньше связей с host FS;
- ближе к production.

Минусы:

- сложнее дебажить вручную;
- сложнее импорт/экспорт проекта.

Рекомендация:

- для dev использовать bind mount или managed workspace volume;
- сразу абстрагировать workspace через сервис, чтобы позже сменить реализацию.

## 6.3 Ограничения workspace

Runtime должен:

- запрещать path traversal;
- запрещать доступ за пределы root;
- нормализовать пути;
- логировать destructive operations;
- ограничивать размер файлов и частоту операций при необходимости.

## 7. Execution layer design

## 7.1 Базовый подход

Команды должны запускаться не внутри `api` и не внутри `web`, а в отдельной execution среде.

Есть 2 практических варианта MVP:

### Вариант A. long-lived `sandbox-runner` container

Плюсы:

- проще реализовать;
- быстрее ответы;
- меньше orchestration overhead.

Минусы:

- накопление состояния;
- сложнее isolation between runs;
- выше риск дрейфа окружения.

### Вариант B. disposable container per command/run

Плюсы:

- лучшая изоляция;
- меньше загрязнение среды;
- ближе к production-safe модели.

Минусы:

- больше накладные расходы;
- сложнее caching;
- выше латентность.

Рекомендация для MVP:

- long-lived worker + disposable task containers для выполнения опасных команд;
- файловые операции можно делать через sandbox service;
- shell/install/test команды лучше выполнять в disposable container.

## 7.2 Runtime profiles

Нужно сразу ввести профили выполнения:

- `safe-readonly`
- `workspace-edit`
- `dev-exec`

### `safe-readonly`

- чтение файлов;
- без записи;
- без команд.

### `workspace-edit`

- чтение/запись файлов;
- без shell-команд по умолчанию.

### `dev-exec`

- чтение/запись файлов;
- shell-команды;
- установка зависимостей;
- project build/test commands.

## 7.3 Docker внутри execution layer

Так как весь продукт уже работает в Docker, важно не путать 2 роли Docker:

1. Docker как среда приложения
2. Docker как среда agent task execution

Это должны быть логически разные уровни.

Нежелательный вариант:

- давать агенту unrestricted доступ к Docker daemon, который управляет самими app-контейнерами.

Для MVP допустимы 2 подхода:

### Подход A. отдельный runner service с контролируемыми командами

Agent не вызывает `docker` напрямую. Вместо этого:

- `worker` вызывает runner API;
- runner создаёт заранее разрешённые task containers;
- агент видит не Docker daemon, а только tool abstraction.

### Подход B. docker socket доступ только runner-контейнеру

Если используется Docker API:

- доступ должен быть только у `sandbox-runner`;
- `api` и `web` не должны иметь docker socket;
- runner должен создавать контейнеры по белому списку образов и опций.

Рекомендация для MVP:

- использовать `sandbox-runner` как единственную точку доступа к task containers.

## 8. Политика зависимостей

## 8.1 Базовые образы

Стоит заранее сделать набор образов:

- `agent-sandbox-node`
- `agent-sandbox-python`
- `agent-sandbox-fullstack`

Опционально:

- `agent-sandbox-flutter`

## 8.2 Почему не надо ставить всё на лету в app container

Если агент ставит пакеты в `api` или `worker` контейнер:

- среда продукта становится нестабильной;
- ломается воспроизводимость;
- возможны конфликты зависимостей;
- становится трудно дебажить.

Поэтому:

- install идёт только в execution containers;
- app containers собираются отдельно и воспроизводимо.

## 8.3 Кеширование зависимостей

Для ускорения MVP можно использовать:

- Docker layer cache;
- volume cache для package manager directories;
- runtime-specific cache volumes.

Но кеш не должен ломать изоляцию между проектами.

## 9. Agent orchestration design

## 9.1 Сервисы внутри worker

`worker` логически делится на:

- `run manager`
- `context builder`
- `memory manager`
- `tool dispatcher`
- `summary manager`
- `artifact recorder`

## 9.2 Context builder

Берёт из БД:

- сообщения ветки;
- summary;
- working memory;
- project memory;
- chat settings;
- policy profile.

Дальше строит model payload по аналогии с `MemoryManager` из `ai_manager`, но уже server-side.

## 9.3 Tool dispatcher

Не даёт модели прямой доступ к shell и файлам.

Вместо этого:

- принимает tool intent;
- валидирует параметры;
- проверяет policy;
- вызывает конкретный backend tool adapter;
- записывает run step.

## 10. Data design

## 10.1 Ключевые таблицы

- `projects`
- `workspaces`
- `chats`
- `branches`
- `messages`
- `checkpoints`
- `project_memories`
- `runs`
- `run_steps`
- `command_runs`
- `artifacts`
- `audit_logs`

## 10.2 Почему `ChatSession` нельзя хранить как один blob

В `ai_manager` это удобно, потому что приложение локальное.

В web-системе это плохо, потому что:

- невозможно частично загружать большие данные;
- неудобно стримить updates;
- сложно делать поиск и аналитику;
- трудно поддерживать конкурентные изменения;
- ветки и checkpoint-ы начинают дублировать большие куски JSON.

Поэтому storage должен быть нормализован.

## 11. UI design

## 11.1 Основные зоны экрана

В MVP экран проекта лучше поделить на 4 панели:

- список чатов и веток;
- основная чат-лента;
- memory/context sidebar;
- workspace/logs sidebar.

## 11.2 Что важно показать пользователю

Так как агент работает на сервере, UI должен делать это прозрачным:

- какой workspace сейчас активен;
- какой runtime profile используется;
- какие команды выполнялись;
- где агент что изменил;
- требуется ли подтверждение;
- был ли запуск в sandbox.

## 12. Dev deployment

## 12.1 Предлагаемый `docker-compose` состав

На dev-этапе стоит иметь такой compose stack:

- `web`
- `api`
- `worker`
- `postgres`
- `redis`
- `minio` опционально
- `sandbox-runner`

## 12.2 Shared volumes

Нужны как минимум:

- volume для БД;
- volume для Redis при необходимости;
- volume или bind mount для project workspaces;
- volume для артефактов;
- volume для runtime caches.

## 12.3 Dev workflow

Ожидаемый сценарий запуска:

1. `docker compose up`
2. открывается web UI
3. backend и worker подключаются к БД и очереди
4. agent runs выполняются через sandbox-runner

## 13. Security baseline

Даже для MVP нужно обеспечить:

- отсутствие shell execution в `web`/`api`;
- ограничение доступа к docker control plane;
- path isolation для workspace;
- logging всех command/file changes;
- timeouts;
- CPU/RAM limits у task containers;
- secret masking.

## 14. Рекомендуемое техническое решение для старта

Самый практичный стартовый вариант:

- `Next.js` в контейнере `web`
- `NestJS` в контейнере `api`
- отдельный `worker` на `BullMQ`
- `PostgreSQL`
- `Redis`
- `sandbox-runner` как отдельный сервис
- task execution через disposable containers из белого списка образов

Почему это хороший старт:

- просто поднять локально;
- просто объяснить;
- легко масштабировать дальше;
- уже есть безопасная граница между app и execution.

## 15. Эволюция после MVP

Когда MVP заработает, дальше можно развивать:

- per-project isolated runner;
- microVM вместо plain Docker;
- vector retrieval;
- branch compare/merge;
- richer policy engine;
- browser automation;
- multi-user collaboration.

## 16. Следующий шаг

После этого документа полезно сделать один из двух артефактов:

1. `DB_SCHEMA.md`
2. `DOCKER_ARCHITECTURE.md`

Если цель сразу перейти к реализации, я бы следующим сделал `DB_SCHEMA.md`, а затем `docker-compose` каркас проекта.
