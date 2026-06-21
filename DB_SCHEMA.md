# DB Schema: Web Agent Platform

## 1. Цель

Этот документ описывает минимальную схему данных для MVP веб-агента.

Схема должна поддерживать:

- пользователей;
- проекты;
- server-side workspace;
- чаты и ветки;
- checkpoint-ы;
- сообщения;
- project memory;
- agent runs;
- command runs;
- audit trail;
- последующее расширение без слома модели.

Документ основан на:

- [AGENT_WEB_ANALYSIS.md](/Users/aleksandr/ai_projects/ai_web_server_agent/AGENT_WEB_ANALYSIS.md)
- [MVP_SPEC.md](/Users/aleksandr/ai_projects/ai_web_server_agent/MVP_SPEC.md)
- [SYSTEM_DESIGN.md](/Users/aleksandr/ai_projects/ai_web_server_agent/SYSTEM_DESIGN.md)

## 2. Принципы схемы

## 2.1 Нормализация

Нельзя хранить весь чат как один большой JSON blob по модели desktop `ChatSession`.

Нужно разложить данные по отдельным сущностям:

- project
- chat
- branch
- message
- checkpoint
- memory
- run
- run step

## 2.2 Event-friendly модель

Система должна уметь:

- постепенно достраивать историю;
- стримить события в UI;
- пересобирать контекст;
- хранить полную историю действий агента.

Поэтому важны:

- timestamps;
- status fields;
- foreign keys;
- audit records;
- технические JSON-поля только там, где это оправдано.

## 2.3 Границы данных

### Проектный уровень

На уровне проекта храним:

- метаданные;
- workspace;
- project memory;
- общие настройки.

### Уровень чата

На уровне чата храним:

- логический контейнер диалога.

### Уровень ветки

На уровне ветки храним:

- последовательность сообщений;
- summary;
- working memory;
- связь с родителем;
- fork origin.

### Уровень run

На уровне run храним:

- конкретный запуск агента;
- tool steps;
- артефакты;
- командные логи.

## 3. ER overview

```mermaid
erDiagram
  USERS ||--o{ PROJECTS : owns
  PROJECTS ||--|| WORKSPACES : has
  PROJECTS ||--|| PROJECT_MEMORIES : has
  PROJECTS ||--o{ CHATS : contains
  CHATS ||--o{ BRANCHES : contains
  BRANCHES ||--o{ MESSAGES : has
  BRANCHES ||--o{ CHECKPOINTS : snapshots
  BRANCHES ||--o{ RUNS : executes
  RUNS ||--o{ RUN_STEPS : records
  RUNS ||--o{ COMMAND_RUNS : spawns
  RUNS ||--o{ ARTIFACTS : produces
  PROJECTS ||--o{ AUDIT_LOGS : emits
```

## 4. Основные таблицы

## 4.1 `users`

Назначение:

- владельцы проектов;
- авторы действий;
- субъект авторизации.

Поля:

- `id` `uuid pk`
- `email` `text unique not null`
- `name` `text`
- `password_hash` `text` или внешний auth id
- `created_at` `timestamptz not null`
- `updated_at` `timestamptz not null`

Индексы:

- unique index on `email`

## 4.2 `projects`

Назначение:

- корневая сущность проекта агента.

Поля:

- `id` `uuid pk`
- `owner_user_id` `uuid fk users(id) not null`
- `name` `text not null`
- `slug` `text not null`
- `description` `text`
- `default_model` `text not null`
- `default_temperature` `numeric(4,2) not null`
- `default_max_tokens` `integer not null`
- `default_system_prompt` `text not null default ''`
- `default_context_strategy` `text not null`
- `default_recent_messages_limit` `integer not null default 12`
- `enable_context_compression` `boolean not null default false`
- `uncompressed_messages_count` `integer not null default 4`
- `policy_mode` `text not null`
- `status` `text not null default 'active'`
- `created_at` `timestamptz not null`
- `updated_at` `timestamptz not null`

Ограничения:

- `slug` уникален в рамках `owner_user_id`
- `default_context_strategy` в enum-like наборе
- `policy_mode` в enum-like наборе

Индексы:

- unique index on `(owner_user_id, slug)`
- index on `(owner_user_id, created_at desc)`

## 4.3 `workspaces`

Назначение:

- server-side рабочая директория проекта.

Поля:

- `id` `uuid pk`
- `project_id` `uuid fk projects(id) unique not null`
- `storage_driver` `text not null`
- `root_path` `text`
- `docker_volume_name` `text`
- `runtime_profile` `text not null`
- `status` `text not null default 'ready'`
- `last_used_at` `timestamptz`
- `created_at` `timestamptz not null`
- `updated_at` `timestamptz not null`

Комментарии:

- `storage_driver` может быть `bind_mount` или `docker_volume`
- `root_path` полезен для dev
- `docker_volume_name` полезен для container-first сценария

Индексы:

- unique index on `project_id`

## 4.4 `project_memories`

Назначение:

- server-side вариант `LongTermMemory` из `ai_manager`.

Поля:

- `id` `uuid pk`
- `project_id` `uuid fk projects(id) unique not null`
- `profile_json` `jsonb not null default '{}'`
- `preferences_json` `jsonb not null default '{}'`
- `project_decisions_json` `jsonb not null default '[]'`
- `knowledge_json` `jsonb not null default '[]'`
- `version` `integer not null default 1`
- `updated_by_user_id` `uuid fk users(id)`
- `created_at` `timestamptz not null`
- `updated_at` `timestamptz not null`

Комментарии:

- на MVP можно хранить эти блоки как `jsonb`
- later можно выделить отдельные memory entries

## 4.5 `chats`

Назначение:

- логический контейнер беседы внутри проекта.

Поля:

- `id` `uuid pk`
- `project_id` `uuid fk projects(id) not null`
- `title` `text not null`
- `status` `text not null default 'active'`
- `created_by_user_id` `uuid fk users(id) not null`
- `created_at` `timestamptz not null`
- `updated_at` `timestamptz not null`

Индексы:

- index on `(project_id, updated_at desc)`

## 4.6 `branches`

Назначение:

- отдельная ветка внутри чата.

Поля:

- `id` `uuid pk`
- `chat_id` `uuid fk chats(id) not null`
- `title` `text not null`
- `parent_branch_id` `uuid fk branches(id)`
- `fork_checkpoint_id` `uuid`
- `fork_message_id` `uuid`
- `working_memory_goal` `text not null default ''`
- `working_memory_current_task` `text not null default ''`
- `working_memory_constraints_json` `jsonb not null default '[]'`
- `working_memory_decisions_json` `jsonb not null default '[]'`
- `working_memory_facts_json` `jsonb not null default '{}'`
- `working_memory_notes_json` `jsonb not null default '[]'`
- `short_term_summary` `text not null default ''`
- `message_count` `integer not null default 0`
- `last_message_at` `timestamptz`
- `status` `text not null default 'active'`
- `created_by_user_id` `uuid fk users(id) not null`
- `created_at` `timestamptz not null`
- `updated_at` `timestamptz not null`

Комментарии:

- `working_memory_*` — server-side аналог `WorkingMemory`
- `short_term_summary` — аналог `ShortTermMemory.summary`
- `fork_checkpoint_id` и `fork_message_id` позволяют сохранить происхождение ветки

Индексы:

- index on `(chat_id, updated_at desc)`
- index on `parent_branch_id`

## 4.7 `messages`

Назначение:

- сообщения пользователя, агента и tool/system events.

Поля:

- `id` `uuid pk`
- `branch_id` `uuid fk branches(id) not null`
- `run_id` `uuid fk runs(id)`
- `role` `text not null`
- `kind` `text not null default 'message'`
- `content_text` `text not null`
- `seq_no` `integer not null`
- `token_count_estimate` `integer`
- `metadata_json` `jsonb not null default '{}'`
- `created_by_user_id` `uuid fk users(id)`
- `created_at` `timestamptz not null`

Комментарии:

- `role`: `user`, `assistant`, `system`, `tool`
- `kind`: `message`, `summary_marker`, `approval_request`, `tool_output_ref`

Индексы:

- unique index on `(branch_id, seq_no)`
- index on `(branch_id, created_at)`
- index on `run_id`

## 4.8 `checkpoints`

Назначение:

- пользовательские точки фиксации для ветвления.

Поля:

- `id` `uuid pk`
- `branch_id` `uuid fk branches(id) not null`
- `title` `text not null`
- `message_seq_cutoff` `integer not null`
- `summary_snapshot` `text not null default ''`
- `working_memory_snapshot_json` `jsonb not null default '{}'`
- `metadata_json` `jsonb not null default '{}'`
- `created_by_user_id` `uuid fk users(id) not null`
- `created_at` `timestamptz not null`

Комментарии:

- вместо копии всего чата храним referential snapshot
- `message_seq_cutoff` показывает до какого сообщения ветка была зафиксирована

Индексы:

- index on `(branch_id, created_at desc)`

## 4.9 `runs`

Назначение:

- конкретный запуск агента.

Поля:

- `id` `uuid pk`
- `project_id` `uuid fk projects(id) not null`
- `chat_id` `uuid fk chats(id) not null`
- `branch_id` `uuid fk branches(id) not null`
- `triggered_by_user_id` `uuid fk users(id)`
- `status` `text not null`
- `run_mode` `text not null`
- `model` `text not null`
- `temperature` `numeric(4,2)`
- `max_tokens` `integer`
- `system_prompt_snapshot` `text not null default ''`
- `context_strategy_snapshot` `text not null`
- `policy_mode_snapshot` `text not null`
- `summary_used` `text not null default ''`
- `working_memory_block_used` `text not null default ''`
- `project_memory_block_used` `text not null default ''`
- `started_at` `timestamptz`
- `completed_at` `timestamptz`
- `error_text` `text`
- `created_at` `timestamptz not null`
- `updated_at` `timestamptz not null`

Статусы:

- `queued`
- `running`
- `waiting_approval`
- `completed`
- `failed`
- `cancelled`

Индексы:

- index on `(branch_id, created_at desc)`
- index on `(project_id, created_at desc)`
- index on `status`

## 4.10 `run_steps`

Назначение:

- пошаговый журнал выполнения run.

Поля:

- `id` `uuid pk`
- `run_id` `uuid fk runs(id) not null`
- `step_no` `integer not null`
- `step_type` `text not null`
- `status` `text not null`
- `title` `text not null`
- `input_json` `jsonb not null default '{}'`
- `output_json` `jsonb not null default '{}'`
- `error_text` `text`
- `started_at` `timestamptz`
- `completed_at` `timestamptz`
- `created_at` `timestamptz not null`

Примеры `step_type`:

- `model_request`
- `model_response`
- `read_file`
- `write_file`
- `command`
- `summary`
- `memory_update`
- `approval`

Индексы:

- unique index on `(run_id, step_no)`
- index on `(run_id, created_at)`

## 4.11 `command_runs`

Назначение:

- детальная запись запусков shell-команд.

Поля:

- `id` `uuid pk`
- `run_id` `uuid fk runs(id) not null`
- `branch_id` `uuid fk branches(id) not null`
- `workspace_id` `uuid fk workspaces(id) not null`
- `command_text` `text not null`
- `cwd_path` `text`
- `runtime_profile` `text not null`
- `stdout_text` `text not null default ''`
- `stderr_text` `text not null default ''`
- `combined_output_text` `text not null default ''`
- `exit_code` `integer`
- `elapsed_ms` `integer`
- `status` `text not null`
- `started_at` `timestamptz`
- `completed_at` `timestamptz`
- `created_at` `timestamptz not null`

Комментарии:

- это server-side аналог `ChatCommandRunRecord`
- `combined_output_text` нужен для удобного UI доступа

Индексы:

- index on `(branch_id, created_at desc)`
- index on `(run_id, created_at desc)`

## 4.12 `artifacts`

Назначение:

- файлы, diff-ы, summary exports, images, patches и другие результаты run.

Поля:

- `id` `uuid pk`
- `run_id` `uuid fk runs(id) not null`
- `project_id` `uuid fk projects(id) not null`
- `artifact_type` `text not null`
- `storage_backend` `text not null`
- `storage_key` `text not null`
- `display_name` `text not null`
- `mime_type` `text`
- `size_bytes` `bigint`
- `metadata_json` `jsonb not null default '{}'`
- `created_at` `timestamptz not null`

Индексы:

- index on `(run_id, created_at desc)`
- index on `(project_id, created_at desc)`

## 4.13 `audit_logs`

Назначение:

- аудит чувствительных действий.

Поля:

- `id` `uuid pk`
- `project_id` `uuid fk projects(id) not null`
- `user_id` `uuid fk users(id)`
- `run_id` `uuid fk runs(id)`
- `entity_type` `text not null`
- `entity_id` `uuid`
- `action` `text not null`
- `severity` `text not null default 'info'`
- `details_json` `jsonb not null default '{}'`
- `created_at` `timestamptz not null`

Примеры `action`:

- `project.created`
- `branch.created`
- `checkpoint.created`
- `file.read`
- `file.write`
- `file.delete`
- `command.started`
- `command.completed`
- `memory.updated`
- `policy.denied`

Индексы:

- index on `(project_id, created_at desc)`
- index on `(run_id, created_at desc)`
- index on `action`

## 5. Опциональные таблицы для ближайшего расширения

## 5.1 `workspace_files`

Не обязательна для MVP.

Нужна, если захотим:

- кэшировать дерево файлов;
- хранить версии файлов;
- индексировать файлы для поиска;
- фиксировать хеши.

## 5.2 `memory_entries`

Не обязательна для MVP.

Нужна, если:

- project memory разрастётся;
- понадобится semantic retrieval;
- появится vector storage.

Тогда `project_memories` можно оставить как aggregated snapshot, а granular данные хранить отдельно.

## 5.3 `secrets`

Лучше предусмотреть рано, даже если в MVP минимум логики.

Поля:

- `id`
- `project_id`
- `name`
- `ciphertext`
- `scope`
- `created_at`
- `updated_at`

Но реальную криптографическую схему лучше описать отдельно.

## 6. Enum-like значения

На MVP этапе можно держать их как `text + check constraint` или как application enums.

## 6.1 `projects.policy_mode`

- `advice_only`
- `workspace_edit_with_confirmation`
- `command_execution`

## 6.2 `projects.default_context_strategy`

- `full_history`
- `sliding_window`
- `sticky_facts`

## 6.3 `workspaces.runtime_profile`

- `safe-readonly`
- `workspace-edit`
- `dev-exec`

## 6.4 `runs.run_mode`

- `interactive_chat`
- `manual_command`
- `summary_job`
- `memory_sync`

## 6.5 `messages.role`

- `user`
- `assistant`
- `system`
- `tool`

## 7. Что хранить как JSONB

Для MVP разумно хранить как `jsonb`:

- `project memory` structured maps/lists
- `working memory` списки и key-value facts
- `run step input/output`
- `message metadata`
- `artifact metadata`
- `audit details`

Это даст скорость старта, но без полного ухода в blob-модель.

## 8. Что важно индексировать

Критичные индексы:

- проекты пользователя;
- чаты проекта;
- ветки чата;
- сообщения ветки по `seq_no`;
- run-ы по ветке и проекту;
- command runs по ветке;
- audit logs по проекту.

Если этого не сделать, UI быстро станет медленным на длинной истории.

## 9. Правила обновления данных

## 9.1 При создании сообщения

Нужно:

- вставить запись в `messages`;
- обновить `branches.message_count`;
- обновить `branches.last_message_at`;
- обновить `branches.updated_at`;
- обновить `chats.updated_at`;

## 9.2 При создании checkpoint

Нужно:

- взять текущий `message_seq_cutoff`;
- сохранить summary snapshot;
- сохранить working memory snapshot;
- вставить запись в `checkpoints`;
- записать audit event.

## 9.3 При создании ветки

Нужно:

- создать новую запись в `branches`;
- установить `parent_branch_id`;
- проставить `fork_checkpoint_id` или `fork_message_id`;
- скопировать только working memory/summary snapshot, но не дублировать все сообщения;
- записать audit event.

## 9.4 При запуске run

Нужно:

- вставить `runs`;
- добавлять `run_steps` по мере выполнения;
- при shell execution создавать `command_runs`;
- при завершении менять статус и временные метки.

## 10. Отличия от desktop-модели `ai_manager`

В `ai_manager`:

- чат хранится как богатый локальный объект;
- checkpoint содержит копии сообщений и логов;
- persistence простая и локальная;
- file/command history вложены в chat state.

В web-модели:

- данные нормализованы;
- ветки и checkpoint-ы референсные;
- команды и run-ы хранятся отдельно;
- память живёт на проектном и branch уровне;
- система лучше подходит для worker execution и streaming UI.

## 11. Рекомендуемый порядок миграций

Для старта удобно делать миграции в таком порядке:

1. `users`
2. `projects`
3. `workspaces`
4. `project_memories`
5. `chats`
6. `branches`
7. `messages`
8. `checkpoints`
9. `runs`
10. `run_steps`
11. `command_runs`
12. `artifacts`
13. `audit_logs`

## 12. Следующий шаг

После этой схемы логично сделать один из двух артефактов:

1. `BACKEND_MODULES.md`
2. `DOCKER_ARCHITECTURE.md`

Если цель быстрее перейти к коду, я бы следующим сделал `DOCKER_ARCHITECTURE.md`, а после него уже каркас `docker-compose.yml` и backend scaffold.
