# Анализ: веб-агент с серверным исполнением

## 0. Основа анализа: что реально есть в `ai_manager`

Анализ ниже теперь опирается не только на описание, но и на существующую реализацию `ai_manager` в `/Users/aleksandr/projects/ai_manager`.

Ключевые наблюдения по коду:

- память уже разделена на `short-term`, `working`, `long-term`;
- есть `MemoryManager`, который сам собирает payload контекста для модели;
- есть несколько стратегий контекста: `full_history`, `sliding_window`, `sticky_facts`, `branching`;
- ветвление реализовано через `checkpoint`, из которого создаётся новый чат;
- у чата есть логи, задачи, checkpoint-ы и история запусков команд;
- есть политика прав: `adviceOnly`, `fullAccessWithConfirmation`, `commandExecution`;
- доступ к файлам и командам привязан к локальной папке проекта;
- команды запускаются локально через `Process.start('/bin/zsh', ['-lc', ...])`;
- persistence локальная, JSON-based.

Это важный вывод: в `ai_manager` уже хорошо оформлена именно доменная модель агента, но execution model пока desktop-local.

## 1. Цель

Нужно сделать веб-версию агента с возможностями, похожими на `ai_manager`, но без привязки к локальному ПК. Агент должен работать на сервере и поддерживать:

- историю чатов;
- проекты и изоляцию контекста по проектам;
- память проекта;
- ветвление чатов;
- сжатие контекста;
- выполнение задач на сервере;
- запуск Docker-контейнеров;
- установку дополнительных библиотек и инструментов;
- работу через веб-интерфейс.

Главное отличие от Flutter desktop-реализации: агент становится не локальным приложением, а удалённой multi-tenant системой с постоянным серверным состоянием и контролем безопасности.

## 2. Что меняется по сравнению с desktop-агентом

В desktop-модели агент обычно опирается на локальную машину пользователя:

- локальная файловая система;
- локальные процессы;
- локальный Docker;
- локальные токены и ключи;
- UI и runtime живут рядом.

В web/server-модели это уже отдельная платформа:

- UI работает в браузере;
- агент живёт на сервере;
- выполнение команд происходит в серверной песочнице;
- доступ к Docker и пакетным менеджерам нужно жёстко ограничивать;
- нужно хранить состояния сессий, проектов, памяти и задач централизованно;
- нужно проектировать многопользовательский режим даже если сначала пользователей мало.

Практически это означает:

- `ChatSession` из desktop-версии нельзя просто хранить как один JSON blob;
- `ProjectCommandService` нельзя переносить на сервер в почти том же виде;
- `FileAccessService` нужно превращать в sandboxed workspace service;
- checkpoint-based branching нужно перевести в нормальную серверную модель веток и snapshots.

## 3. Рекомендуемая архитектура

## 3.1 Верхний уровень

Рекомендуемое разбиение:

1. `Web UI`
2. `API Backend`
3. `Agent Orchestrator`
4. `Execution Runtime`
5. `Persistence Layer`
6. `Observability/Security Layer`

Поток работы:

1. Пользователь создаёт проект или чат в веб-интерфейсе.
2. UI отправляет сообщение в backend.
3. Backend создаёт agent run.
4. Orchestrator собирает контекст: история, память проекта, ветка чата, вложения, системные инструкции.
5. Агент решает, нужен ли tool call: shell, Docker, package install, git, browser automation, file ops.
6. Команды отправляются в isolated runtime.
7. Результаты сохраняются в БД и стримятся обратно в UI.

## 3.2 Технологический стек

Базовый стек для такой системы:

- Frontend: `Next.js` или `React` SPA с SSR по необходимости.
- Backend API: `Node.js/NestJS` или `Python/FastAPI`.
- Real-time transport: `WebSocket` или `Server-Sent Events`.
- Queue/Jobs: `Redis + BullMQ` или `RabbitMQ`.
- Database: `PostgreSQL`.
- Object storage: `S3/MinIO` для вложений, логов, артефактов.
- Search/embeddings: `pgvector` в PostgreSQL как старт.
- Runtime isolation: `Docker` как минимум, позже `Firecracker`, `gVisor` или отдельные worker-ноды.

Если важна скорость запуска, наиболее практичный вариант:

- `Next.js` для UI + API gateway;
- `NestJS` или отдельный `FastAPI` backend;
- `PostgreSQL + pgvector`;
- `Redis`;
- `Docker-based workers`.

## 4. Ключевые доменные сущности

Нужно заложить устойчивую модель данных.

Основные сущности:

- `users`
- `projects`
- `project_memories`
- `chats`
- `chat_branches`
- `messages`
- `runs`
- `tool_calls`
- `artifacts`
- `execution_environments`
- `secrets`
- `snapshots`

Минимальные связи:

- у пользователя много проектов;
- у проекта много чатов;
- у чата много веток;
- у ветки много сообщений;
- у проекта есть долговременная память;
- каждый запуск агента связан с конкретным проектом, веткой и execution environment.

## 5. Как перенести ключевые функции `ai_manager`

## 5.1 История

История должна храниться не просто как список сообщений, а как событие-ориентированный журнал:

- user message;
- assistant message;
- tool request;
- tool result;
- summary/compression event;
- branch creation event;
- memory update event.

Это даст:

- воспроизводимость;
- отладку;
- пересборку контекста;
- аудит действий агента.

Что видно в `ai_manager`:

- сейчас история, логи, tasks, checkpoints и command runs хранятся внутри `ChatSession`;
- это удобно для desktop, но неудобно для сервера, поиска, аналитики и частичных загрузок.

Для web-версии лучше вынести это в отдельные таблицы/коллекции, а не хранить как единый сериализованный объект.

## 5.2 Проекты

Проект — это контейнер контекста:

- своя память;
- свои файлы;
- свои секреты;
- свои execution runners;
- свои git-репозитории;
- свои настройки модели и tool policy.

Нельзя хранить всё на уровне одного глобального чата.

Что уже есть в `ai_manager`:

- `projectDirectoryPath`;
- file access и command execution от этой директории;
- часть project knowledge уже живёт в long-term memory.

Для web-версии `projectDirectoryPath` должен стать не просто строкой пути, а сущностью `workspace`:

- где реально лежат файлы;
- к какому runtime подключён проект;
- какие secrets доступны;
- какие Docker/runtime profiles разрешены.

## 5.3 Память проекта

Память лучше разделить на 3 типа:

1. `Structured memory`
   - цели проекта;
   - стек;
   - правила;
   - ссылки;
   - known decisions.

2. `Semantic memory`
   - векторные куски заметок, решений, описаний кода.

3. `Operational memory`
   - последние успешные команды;
   - активные контейнеры;
   - параметры окружения;
   - состояние рабочего пространства.

Важно: агент не должен бесконтрольно сам переписывать долговременную память. Нужны правила:

- автообновление только по whitelist типов данных;
- ручное подтверждение для критичных изменений;
- версия памяти и diff.

Что уже удачно сделано в `ai_manager`:

- память уже разделена на уровни в [memory_models.dart](/Users/aleksandr/projects/ai_manager/lib/memory_models.dart);
- сборка контекста централизована в [memory_manager.dart](/Users/aleksandr/projects/ai_manager/lib/memory_manager.dart).

Это можно почти напрямую перенести в backend-domain слой:

- `ShortTermMemory` -> summary blocks;
- `WorkingMemory` -> state текущего run/branch;
- `LongTermMemory` -> project memory.

Но для web-версии стоит изменить границы:

- `working memory` лучше хранить на уровне ветки или активного run;
- `long-term memory` хранить на уровне проекта;
- `short-term summary` хранить как отдельные сгенерированные summary-артефакты, а не только как поле внутри одного chat object.

## 5.4 Ветвление чатов

Ветвление нужно строить не как копию всей истории, а как DAG:

- `branch_id`
- `parent_branch_id`
- `fork_message_id`

Тогда можно:

- дешёво создавать альтернативные сценарии;
- сравнивать ветки;
- делать merge summary;
- не дублировать весь контент.

Что сейчас в `ai_manager`:

- ветка создаётся из checkpoint;
- checkpoint содержит snapshot `memory + messages + logs + next ids`;
- новый чат получает `parentChatId` и `parentCheckpointTitle`.

Это хороший MVP-подход, но для web/server-версии он дорогой:

- дублирует сообщения;
- дублирует логи;
- усложняет merge и compare;
- увеличивает storage.

Рекомендация:

- сохранить идею `checkpoint` как user-facing feature;
- внутри хранить ветки как DAG + snapshot references;
- для branch creation сохранять `fork_from_message_id` или `fork_from_checkpoint_id`, а не копию всего чата.

## 5.5 Сжатие контекста

Сжатие должно быть многоуровневым:

1. `message-level summaries`
2. `branch-level summaries`
3. `project memory extraction`
4. `tool-output reduction`

Правильный pipeline:

1. длинные tool outputs режутся и нормализуются;
2. старые сообщения сворачиваются в summary blocks;
3. важные факты переносятся в project memory;
4. полный raw log остаётся в БД и/или object storage.

Нельзя удалять сырой лог безвозвратно.

Что уже видно в `ai_manager`:

- есть `enableContextCompression`;
- есть `uncompressedMessagesCount`;
- при `fullHistory + compression` в prompt попадает summary и последние N сообщений;
- это уже хорошая рабочая схема для первого production MVP.

Рекомендация:

- сохранить эту стратегию как один из режимов backend context builder;
- расширить её server-side summarization jobs;
- summary делать версионируемым и привязанным к диапазонам сообщений.

## 6. Самая важная часть: серверное исполнение агента

Это ядро всей системы. Тут основная сложность.

## 6.1 Почему нельзя просто дать агенту доступ к shell на сервере

Если агент умеет:

- запускать команды;
- ставить пакеты;
- поднимать Docker;
- читать и писать файлы;
- работать с git;

то без изоляции он быстро становится root-like automation surface. Это высокий риск:

- удаление данных;
- утечка секретов;
- криптомайнинг;
- сетевые атаки;
- побег из контейнера;
- uncontrolled resource usage.

Поэтому выполнять команды нужно не в основном backend-контейнере, а в отдельном рантайме.

Что сейчас в `ai_manager`:

- [project_command_service.dart](/Users/aleksandr/projects/ai_manager/lib/project_command_service.dart) запускает команды локально через `zsh`;
- [file_access_service.dart](/Users/aleksandr/projects/ai_manager/lib/file_access_service.dart) читает/пишет файлы прямо в выбранной папке;
- политика доступа задаёт UI-level ограничения, но не sandbox isolation.

Это означает, что при переносе в web нельзя переносить implementation, можно переносить только product semantics:

- пользователь видит проект;
- у проекта есть рабочая директория;
- агент может читать файлы;
- агент может запускать команды;
- некоторые действия ограничены policy.

## 6.2 Рекомендуемая модель исполнения

Лучший практический старт:

- основной backend отдельно;
- отдельные `worker` процессы;
- каждый agent run получает `ephemeral workspace`;
- shell/tool calls идут в отдельный контейнер;
- долгоживущие project workspaces живут отдельно от API.

Модель:

1. Пользователь запускает задачу.
2. Backend создаёт `run`.
3. Orchestrator выбирает `execution policy`.
4. Worker поднимает контейнер из заранее подготовленного образа.
5. В контейнер монтируется project workspace.
6. Агент выполняет команды только внутри этого контейнера.
7. Логи, артефакты и изменения сохраняются.

Mapping из `ai_manager` в web-runtime:

- `projectDirectoryPath` -> `workspace mount`;
- `ProjectCommandPreset` -> `tool templates` или `approved runbooks`;
- `ChatCommandRunRecord` -> `run_step` / `tool_result`;
- локальный `commandExecution` policy -> server-side permission policy + approval gates.

## 6.3 Execution modes

Имеет смысл сразу заложить несколько режимов:

### A. `Safe mode`

- чтение файлов;
- ограниченный shell;
- без сети;
- без package install;
- без docker-in-docker.

Подходит для анализа, рефакторинга, документации.

### B. `Dev mode`

- shell;
- сеть по allowlist;
- установка зависимостей;
- запуск тестов;
- ограниченный Docker.

Подходит для реальной разработки.

### C. `Privileged task mode`

- отдельное явное подтверждение;
- жёсткий audit trail;
- ресурсные лимиты;
- TTL окружения;
- дополнительные guardrails.

Нужен для опасных действий.

## 6.4 Docker support

Если агент должен "поднимать докеры", есть 3 варианта:

1. `Host Docker socket mount`
   - просто внедряется;
   - самый опасный вариант;
   - почти равен root на хосте.

2. `Docker-in-Docker`
   - изоляция лучше;
   - тяжёлый runtime;
   - сложнее с кешами и производительностью.

3. `Remote Docker worker / isolated VM`
   - лучший долгосрочный вариант;
   - сложнее в реализации;
   - безопаснее и масштабируемее.

Рекомендация:

- не давать агенту прямой доступ к `/var/run/docker.sock`;
- на MVP использовать отдельные worker-ноды или отдельные sandbox-контейнеры с контролируемым Docker API;
- для production двигаться к isolated VM/microVM per run или per project.

## 6.5 Установка библиотек и инструментов

Агенту действительно может понадобиться:

- `npm install`
- `pip install`
- `apt/apk` зависимости
- системные утилиты

Это нужно делать не на основном сервере, а в ephemeral/runtime-слое.

Рекомендация:

- держать набор базовых образов:
  - `node-dev`
  - `python-dev`
  - `fullstack-dev`
  - `flutter-dev` при необходимости
- поддержать layer caching;
- разрешать package install только внутри runtime;
- системные пакеты ставить либо в prebuilt image, либо в disposable container.

Идеально:

- агент не вызывает произвольный `apt install` на хосте;
- агент выбирает runtime profile;
- worker поднимает нужный образ.

## 7. Безопасность

Безопасность здесь не optional.

## 7.1 Что обязательно

- изоляция рантайма от backend;
- лимиты CPU/RAM/disk/time;
- секреты в отдельном хранилище;
- redact логов;
- tool permission policy;
- audit trail всех опасных действий;
- rate limiting;
- per-project sandbox;
- TTL и garbage collection временных окружений.

## 7.2 Tool policy

Каждый tool должен иметь policy:

- `read_file`
- `write_file`
- `exec_shell`
- `install_package`
- `network_access`
- `docker_up`
- `git_push`
- `secret_read`

Для каждого:

- кто может;
- в каком режиме;
- нужно ли подтверждение;
- allowed paths / allowed domains / allowed commands.

Это особенно важно, потому что в `ai_manager` policy уже есть концептуально, но enforcement в основном прикладной:

- UI показывает доступные действия;
- сервисы проверяют policy перед отдельными операциями.

В web-версии policy должна применяться на нескольких уровнях:

1. UI
2. API
3. Agent planner
4. Tool executor
5. Runtime sandbox

## 7.3 Секреты

Нельзя хранить API keys в plain text внутри prompt context.

Нужно:

- encrypted secret storage;
- short-lived injection в runtime;
- masking в логах;
- scope per project/environment;
- revoke/rotate flow.

## 8. Оркестрация агента

Сам агент лучше разделить на уровни:

1. `Conversation layer`
2. `Context builder`
3. `Planner`
4. `Tool executor`
5. `Memory manager`
6. `Run summarizer`

Это снижает хаос и упрощает замену моделей.

Хорошая новость: `ai_manager` уже подсказывает полезное разделение обязанностей:

- `MemoryManager` можно перенести почти как есть в backend;
- `ChatRequestSettings` из [openai_chat_service.dart](/Users/aleksandr/projects/ai_manager/lib/openai_chat_service.dart) можно превратить в server-side chat/run settings;
- `ChatSession` из [chat_store.dart](/Users/aleksandr/projects/ai_manager/lib/chat_store.dart) нужно декомпозировать на несколько сущностей БД.

Практический pipeline:

1. Получить user input.
2. Подтянуть project memory.
3. Подтянуть активную ветку и summaries.
4. Построить prompt context.
5. Запустить reasoning/model step.
6. Если нужны tools, выполнять по одному шагу с логированием.
7. Обновить историю, summary и память.
8. Отдать stream в UI.

## 9. Веб-интерфейс

Для usability нужны не только "сообщения чата".

Минимальный UI:

- список проектов;
- список чатов внутри проекта;
- дерево или timeline веток;
- панель памяти проекта;
- поток сообщений;
- live-лог tool execution;
- файловый браузер workspace;
- артефакты: diff, patch, файлы, изображения, отчёты;
- управление sandbox policy;
- статусы рантайма и контейнеров.

Желательно сразу заложить интерфейсы:

- `Chat view`
- `Branch compare`
- `Project memory editor`
- `Run inspector`
- `Execution environment dashboard`

## 10. Что лучше не делать в MVP

Чтобы не утонуть, в первую версию не стоит включать всё сразу.

Необязательное для MVP:

- полноценный multi-user RBAC enterprise-уровня;
- merge веток на уровне сообщений;
- сложный marketplace tool plugins;
- distributed microservices zoo;
- поддержка десятков runtime profiles;
- полный self-hosted browser automation cluster.

## 11. Рекомендуемый MVP

Хороший MVP может включать:

- авторизация;
- проекты;
- чаты;
- ветвление;
- память проекта;
- summary/compression;
- WebSocket streaming;
- server-side shell execution в Docker sandbox;
- файловый workspace проекта;
- установка зависимостей внутри sandbox;
- базовые политики безопасности;
- run logs и audit.

С учётом реального `ai_manager`, MVP можно формулировать ещё точнее:

- переносим memory model почти без изменений;
- переносим checkpoint/branch UX, но меняем storage model;
- переносим permission policy как backend policy engine;
- заменяем local JSON persistence на PostgreSQL;
- заменяем local file/command access на isolated worker runtime.

## 12. Предлагаемая архитектура MVP

### Backend

- `Next.js` frontend
- `NestJS` API/agent backend
- `PostgreSQL + pgvector`
- `Redis + BullMQ`
- `MinIO/S3`

### Execution

- отдельный `worker` сервис;
- запуск одноразовых контейнеров;
- prebuilt sandbox images;
- volume для project workspace;
- resource quotas.

### AI layer

- abstraction над model providers;
- отдельный context builder;
- summarizer worker;
- memory extractor worker.

## 13. Пример модулей backend

- `auth`
- `projects`
- `chats`
- `branches`
- `messages`
- `memory`
- `runs`
- `tools`
- `execution`
- `artifacts`
- `secrets`
- `audit`
- `models`

Дополнительно на основе `ai_manager`:

- `context-builder`
- `summaries`
- `tasks`
- `checkpoints`
- `workspace-files`
- `command-runs`

## 14. Пример таблиц

- `users`
- `projects`
- `project_settings`
- `project_memories`
- `chats`
- `branches`
- `messages`
- `message_chunks`
- `runs`
- `run_steps`
- `tool_calls`
- `tool_results`
- `artifacts`
- `execution_sessions`
- `workspace_snapshots`
- `secrets`
- `audit_logs`

## 15. Основные риски

### Технические

- агент сломает окружение без изоляции;
- Docker access даст почти root-доступ;
- бесконтрольная установка пакетов создаст нестабильные runtime;
- long-running tasks усложнят UX и state management;
- объём истории быстро раздует контекст и расходы.
- прямой перенос desktop `ChatSession` в БД приведёт к тяжёлым blob-объектам и плохой масштабируемости;
- прямой перенос checkpoint-копирования приведёт к большому дублированию данных.

### Продуктовые

- слишком ранняя попытка повторить весь desktop без упрощений;
- отсутствие понятной модели прав и подтверждений;
- смешивание project memory и chat history;
- плохая наблюдаемость действий агента.

## 16. Поэтапный план реализации

### Этап 1. Основа платформы

- auth
- projects
- chats
- messages
- websocket streaming
- PostgreSQL schema

### Этап 2. Agent runtime

- runs
- tool call logging
- isolated shell execution
- artifact storage
- basic summaries

### Этап 3. Project intelligence

- project memory
- semantic retrieval
- branch DAG
- context compression pipeline

### Этап 4. Advanced execution

- runtime profiles
- dependency install
- docker task support
- secrets injection
- policies/approvals

### Этап 5. Production hardening

- quotas
- monitoring
- retries
- audit UI
- backup/restore
- VM/microVM isolation

## 17. Рекомендация по старту

Если цель — реально довести продукт до рабочего состояния, оптимальный путь такой:

1. Не переносить desktop-архитектуру 1-в-1.
2. Разделить `UI`, `agent orchestration`, `execution runtime`.
3. Сразу проектировать execution как изолированный server sandbox.
4. Docker и package installs разрешать только внутри disposable worker environment.
5. Историю, ветки, summary и память хранить как отдельные доменные подсистемы.
6. Начать с MVP на `PostgreSQL + Redis + Docker workers + Next.js/NestJS`.

С учётом изученного `ai_manager` я бы рекомендовал стартовать так:

1. Сначала формально описать mapping `ai_manager domain -> web domain`.
2. Сохранить существующую memory model и context strategies как продуктовую основу.
3. Полностью переписать persistence и execution layers.
4. Не переносить локальные file/command сервисы буквально.
5. Реализовать branch/checkpoint как server entities, а не копирование целого чата.

## 18. Практический вывод

Создание такого web-агента реально, но это уже не "перенос Flutter UI в браузер". Это отдельная серверная платформа для агентного исполнения.

Критически важные решения:

- как устроить изоляцию исполнения;
- как хранить и сжимать контекст;
- как моделировать проекты, ветки и память;
- как безопасно дать агенту shell/Docker/package-install возможности;
- как показать это прозрачно в веб-интерфейсе.

Если делать правильно, то базовая ставка должна быть на:

- backend-first архитектуру;
- sandboxed workers;
- event-based history;
- structured project memory;
- branch DAG;
- explicit security policy.

## 19. Следующий шаг

Следующим артефактом логично сделать один из двух документов:

1. `MVP_SPEC.md` — конкретный scope первой версии.
2. `SYSTEM_DESIGN.md` — схема сервисов, БД, рантаймов и очередей.

Оптимально начать с `MVP_SPEC.md`, чтобы зафиксировать границы первой поставки и не пытаться построить всё сразу.
