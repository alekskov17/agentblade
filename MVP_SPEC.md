# MVP Spec: Web Agent Platform

## 1. Цель MVP

Сделать первую рабочую веб-версию агента, похожего по ключевым возможностям на `ai_manager`, но работающего как серверная система с веб-интерфейсом и изолированным исполнением задач.

MVP должен решить 4 базовые задачи:

1. Пользователь работает с агентом из браузера, а не с локального desktop-приложения.
2. Контекст, история, память и ветки чатов хранятся централизованно на сервере.
3. Агент умеет работать с файлами проекта и запускать команды в sandbox runtime.
4. Архитектура изначально допускает Docker, установку зависимостей и дальнейшее расширение.

## 2. Что переносим из `ai_manager`

Из существующего `ai_manager` в MVP переносим именно продуктовые идеи и доменную модель:

- проекты;
- чаты;
- сообщения;
- история;
- краткосрочная память;
- working memory;
- long-term/project memory;
- checkpoint-ы;
- ветвление чатов;
- стратегии контекста;
- сжатие контекста;
- логи запусков команд;
- политика прав доступа.

Важно: переносим смысл и UX-модель, но не desktop implementation.

## 3. Что не переносим 1-в-1

Следующие части `ai_manager` нельзя буквально повторять в web MVP:

- локальное JSON-хранилище;
- прямой доступ к локальной папке проекта;
- запуск команд через локальный `zsh`;
- file access из UI без серверной изоляции;
- хранение всей сессии одним сериализованным объектом `ChatSession`.

Вместо этого:

- storage будет в `PostgreSQL`;
- файлы проекта живут в server workspace;
- команды выполняются через worker runtime;
- policy применяется на backend и runtime уровнях;
- ветки и checkpoints хранятся как отдельные сущности.

## 4. Состав MVP

## 4.1 Пользовательские функции

MVP должен поддерживать:

- вход в систему;
- список проектов;
- создание проекта;
- список чатов внутри проекта;
- создание нового чата;
- отправку сообщений агенту;
- потоковый ответ агента;
- просмотр истории сообщений;
- создание checkpoint;
- создание ветки из checkpoint;
- просмотр и редактирование project memory;
- просмотр working memory/summary текущей ветки;
- просмотр файлов проекта;
- чтение и запись файлов;
- запуск разрешённых команд;
- просмотр логов команд и run history.

## 4.2 Agent функции

Агент в MVP должен уметь:

- собирать контекст из истории, summary и памяти проекта;
- использовать одну из контекстных стратегий;
- сжимать историю в summary;
- читать файлы проекта;
- изменять файлы проекта;
- запускать shell-команды в sandbox;
- возвращать результат пользователю в виде стрима и логов;
- сохранять действия как audit/run trail.

## 5. Что сознательно не входит в MVP

Чтобы не раздувать первую версию, в MVP не включаем:

- совместную работу нескольких пользователей над одним проектом в реальном времени;
- сложную RBAC-модель;
- полноценный marketplace tools/plugins;
- произвольный Docker orchestration UI;
- browser automation;
- merge веток;
- vector search по большому knowledge base;
- отдельные runtime на разные языки сверх базовых образов;
- автоматический git push / deployment workflows;
- тонкую enterprise-систему approvals.

## 6. Пользовательские сценарии MVP

## 6.1 Базовый сценарий

1. Пользователь создаёт проект.
2. Создаёт чат внутри проекта.
3. Пишет задачу агенту.
4. Агент отвечает, читает файлы проекта и предлагает изменения.
5. При необходимости агент правит файлы и запускает команды.
6. Пользователь видит историю, логи и результаты.

## 6.2 Ветка

1. Пользователь создаёт checkpoint.
2. Создаёт новую ветку от checkpoint.
3. Продолжает альтернативный сценарий работы.

## 6.3 Память проекта

1. Пользователь фиксирует долгосрочные знания проекта.
2. Агент использует их в новых чатах.
3. После длинной работы часть информации попадает в summary и память проекта.

## 7. Архитектура MVP

## 7.1 Компоненты

Минимальный набор сервисов:

- `web-app`
- `api-backend`
- `agent-worker`
- `postgres`
- `redis`
- `object-storage` при необходимости для вложений и больших артефактов

Container-first ограничение для разработки:

- во время разработки система должна запускаться через `docker compose`;
- web UI, backend и worker должны быть контейнеризированы;
- агент не должен зависеть от локального desktop runtime;
- локальная разработка должна быть воспроизводимой одной командой;
- workspace проекта должен монтироваться в контейнеры как volume.

## 7.2 Роли компонентов

### `web-app`

Отвечает за:

- UI;
- аутентификацию пользователя;
- список проектов и чатов;
- отображение стрима ответа;
- просмотр памяти, файлов, логов и веток.

### `api-backend`

Отвечает за:

- REST/WebSocket API;
- авторизацию;
- CRUD по проектам/чатам/веткам;
- запуск agent runs;
- сохранение сообщений, логов и артефактов;
- policy checks;
- оркестрацию воркеров.

### `agent-worker`

Отвечает за:

- выполнение model-driven runs;
- сбор контекста;
- вызовы инструментов;
- исполнение shell/file tools;
- сжатие контекста;
- обновление памяти и записей run steps.

### `execution runtime`

Отвечает за:

- isolated shell;
- доступ к project workspace;
- установку зависимостей;
- ограничение CPU/RAM/time;
- хранение временного состояния в пределах run/session.

Для dev-режима это особенно важно:

- основной стек продукта живёт в Docker;
- runtime исполнения задач не должен ломать контейнер приложения;
- shell/tool execution должен идти либо в отдельном worker-контейнере, либо в отдельном disposable sandbox-контейнере.

## 8. Рекомендуемый стек MVP

Практичный стек для старта:

- Frontend: `Next.js`
- Backend: `NestJS`
- Realtime: `WebSocket`
- DB: `PostgreSQL`
- Queue: `Redis + BullMQ`
- Runtime isolation: `Docker`
- Vector-ready storage: `pgvector`

Допустимая альтернатива:

- Backend: `FastAPI`

Но если нужен единый JS/TS стек, `Next.js + NestJS` выглядит наиболее удобным.

## 9. Доменная модель MVP

## 9.1 Основные сущности

- `User`
- `Project`
- `Workspace`
- `Chat`
- `Branch`
- `Message`
- `Checkpoint`
- `ProjectMemory`
- `Run`
- `RunStep`
- `CommandRun`
- `Artifact`
- `Secret`

## 9.2 Границы сущностей

### `Project`

Содержит:

- метаданные проекта;
- настройки модели по умолчанию;
- project memory;
- привязку к workspace;
- policy profile.

### `Chat`

Содержит:

- логическое пространство разговора внутри проекта.

### `Branch`

Содержит:

- текущую историю одной ветки разговора;
- состояние summary;
- working memory;
- ссылку на родителя;
- ссылку на checkpoint fork-а.

### `Checkpoint`

Содержит:

- пользовательскую точку фиксации;
- ссылку на состояние ветки на момент создания;
- summary/snapshot reference для последующего branching.

### `ProjectMemory`

Содержит:

- profile;
- preferences;
- project decisions;
- reusable knowledge.

Это прямой наследник `LongTermMemory` из `ai_manager`.

## 10. Mapping из `ai_manager` в MVP

### Что переносится почти напрямую

- `ShortTermMemory` -> `branch summaries`
- `WorkingMemory` -> `branch working memory`
- `LongTermMemory` -> `project memory`
- `ChatCommandRunRecord` -> `command_runs`
- `permissionPolicy` -> `tool policy profile`

### Что меняет форму

- `ChatSession` -> набор таблиц/сущностей
- `projectDirectoryPath` -> `workspace`
- `checkpoint snapshot copy` -> `checkpoint + state references`
- `desktop logs` -> `run steps + audit log`

### Что переписывается полностью

- local persistence;
- file access implementation;
- command execution implementation;
- security model;
- run orchestration.

## 11. Контекст и память в MVP

## 11.1 Стратегии контекста

В MVP поддерживаем 3 режима:

- `full_history`
- `sliding_window`
- `sticky_facts`

`branching` в MVP остаётся как пользовательская функция веток, а не как отдельная стратегия prompt builder.

## 11.2 Сборка контекста

Context builder должен собирать:

- system prompt;
- project memory block;
- working memory block;
- summary старой части ветки;
- последние сообщения согласно стратегии;
- релевантные tool outputs при необходимости.

## 11.3 Сжатие контекста

В MVP делаем простую рабочую механику:

- ручной запуск compression;
- авто-сжатие после превышения порога сообщений;
- хранение summary и последних N raw messages;
- полный raw log сохраняется в БД.

## 12. Workspaces и файлы

## 12.1 Требования

У каждого проекта должен быть свой workspace на сервере.

Workspace должен позволять:

- листинг файлов;
- чтение файлов;
- запись файлов;
- создание файлов;
- удаление файлов;
- ограничение доступа только в пределах project root.

## 12.2 Ограничения

В MVP агент работает только в рамках project workspace.

Нельзя:

- выходить за пределы project root;
- читать файлы сервера вне sandbox;
- писать в системные директории.

## 13. Выполнение команд

## 13.1 Что поддерживаем

В MVP поддерживаем:

- запуск shell-команд в sandbox;
- ограниченный набор команд и/или policy-гейт;
- стрим stdout/stderr;
- запись exit code и elapsed time;
- хранение истории запусков.

## 13.2 Как это должно работать

1. Пользователь или агент инициирует команду.
2. Backend проверяет policy.
3. Worker запускает команду внутри sandbox container.
4. Выход команды стримится в UI.
5. Результат сохраняется как `CommandRun` и `RunStep`.

## 13.3 Docker в MVP

Docker должен быть учтён архитектурно, но ограничен по scope.

В MVP:

- допускаем запуск контейнеров только через worker-side controlled flow;
- не даём агенту прямой доступ к host docker socket;
- поддерживаем заранее определённые runtime images;
- не строим полноценный docker orchestration UI.

То есть в MVP Docker — это внутренняя execution технология, а не unrestricted tool surface.

Дополнительное требование для dev-среды:

- продукт сам работает в контейнерах;
- агентские команды не должны выполняться внутри того же контейнера, где крутится основной backend/UI;
- нужен отдельный execution boundary между `app containers` и `task containers`.

## 14. Установка зависимостей

## 14.1 Цель

Агент должен уметь подтягивать зависимости проекта, если это разрешено policy.

## 14.2 Что поддерживаем в MVP

- `npm install`
- `pnpm install` или `yarn install` при необходимости
- `pip install -r requirements.txt`
- базовые проектные команды вроде `npm test`, `pytest`, `flutter test`

## 14.3 Ограничения

- установка происходит только внутри sandbox runtime;
- системные пакеты на хост не ставятся;
- опасные команды требуют отдельного policy уровня;
- зависимости живут в пределах workspace/runtime cache.

## 15. Политики доступа

## 15.1 Policy уровни

Для MVP достаточно 3 режимов, вдохновлённых `ai_manager`:

1. `advice_only`
2. `workspace_edit_with_confirmation`
3. `command_execution`

## 15.2 Что означает каждый режим

### `advice_only`

- агент только отвечает;
- без записи файлов;
- без запуска команд.

### `workspace_edit_with_confirmation`

- агент может предлагать изменения файлов;
- запись файлов только после подтверждения;
- без запуска shell-команд по умолчанию.

### `command_execution`

- агент может читать/писать файлы;
- агент может запускать разрешённые команды;
- все действия логируются.

## 16. UI MVP

## 16.1 Основные экраны

- login
- projects list
- project detail
- chat screen
- branch/checkpoint panel
- project memory panel
- workspace files panel
- command logs / run inspector

## 16.2 Chat screen

На основном экране чата должны быть:

- список сообщений;
- поле ввода;
- индикатор активного run;
- live tool/output log;
- actions: `checkpoint`, `create branch`, `compress context`.

## 17. API MVP

Минимальные API-группы:

- `/auth`
- `/projects`
- `/projects/:id/memory`
- `/projects/:id/workspace`
- `/chats`
- `/branches`
- `/checkpoints`
- `/messages`
- `/runs`
- `/commands`

Realtime:

- WebSocket канал для:
  - token stream;
  - run status;
  - tool status;
  - command stdout/stderr.

## 18. База данных MVP

Минимальные таблицы:

- `users`
- `projects`
- `workspaces`
- `project_memories`
- `chats`
- `branches`
- `checkpoints`
- `messages`
- `runs`
- `run_steps`
- `command_runs`
- `artifacts`
- `audit_logs`

## 19. Нефункциональные требования

MVP должен обеспечивать:

- изоляцию project workspace;
- лимиты на время выполнения команд;
- логирование всех dangerous actions;
- восстановление состояния после перезапуска backend;
- потоковую доставку ответов;
- приемлемую работу на длинных чатах через summaries.

## 20. Ограничения MVP

Сразу фиксируем ограничения первой версии:

- один пользователь или малое число пользователей;
- один сервер или малый пул worker-нод;
- без high-availability;
- без сложной горизонтальной автомасштабируемости;
- без полного zero-trust runtime.

Это нормально для первой поставки.

Но даже в MVP нужно избежать самой опасной anti-pattern схемы:

- нельзя выполнять агентские shell-команды прямо внутри контейнера `web-app` или `api-backend`.

## 21. Критерии готовности MVP

MVP можно считать готовым, если выполняются все условия:

1. Пользователь может открыть веб-интерфейс и создать проект.
2. Пользователь может вести чат с агентом внутри проекта.
3. История, ветки и checkpoints сохраняются на сервере.
4. Память проекта используется в новых запросах.
5. Агент может читать и менять файлы в workspace.
6. Агент может запускать команды в sandbox и возвращать логи.
7. Контекст не разваливается на длинной истории благодаря summary/compression.
8. Все действия агента журналируются.

## 22. План реализации MVP

### Фаза 1. Foundation

- поднять frontend/backend/db/redis;
- собрать `docker-compose.yml` для локальной разработки;
- сделать auth;
- сделать проекты и чаты;
- настроить WebSocket stream.

### Фаза 2. Agent core

- реализовать messages;
- реализовать runs;
- перенести context builder;
- подключить model provider;
- сохранить summaries и memory.

### Фаза 3. Workspace

- создать workspace service;
- файловый браузер;
- read/write/create/delete file API;
- policy checks.

### Фаза 4. Execution

- agent worker;
- sandbox command execution;
- command logs;
- timeouts и resource limits.
- отделить app containers от execution containers.

### Фаза 5. Branching and hardening

- checkpoints;
- branch creation;
- audit logs;
- stabilization UX;
- базовые security guardrails.

## 23. Следующий документ после MVP spec

После этого документа логично сделать:

1. `SYSTEM_DESIGN.md`
2. `DB_SCHEMA.md`
3. `IMPLEMENTATION_PLAN.md`

Лучший следующий шаг: `SYSTEM_DESIGN.md`, потому что он превратит этот MVP scope в схему сервисов, потоков и runtime boundaries.
