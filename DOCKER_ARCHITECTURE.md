# Docker Architecture: Web Agent Platform

## 1. Цель

Этот документ описывает container-first архитектуру проекта для разработки и раннего MVP.

Цели:

- весь продукт запускается через `docker compose`;
- web UI, API и worker изолированы по ролям;
- agent execution не происходит внутри `web` или `api`;
- есть отдельная execution boundary через `sandbox-runner`;
- архитектура остаётся простой для локальной разработки.

## 2. Контейнеры MVP

Базовый стек:

- `web`
- `api`
- `worker`
- `postgres`
- `redis`
- `sandbox-runner`
- `minio` опционально

## 3. Роли контейнеров

### `web`

- UI агента;
- клиент для WebSocket/HTTP;
- не исполняет shell-команды.

### `api`

- REST API;
- auth;
- работа с БД;
- создание `runs`;
- стриминг статусов.

### `worker`

- выполнение agent jobs;
- вызовы модели;
- context builder;
- tool dispatch;
- orchestration sandbox tasks.

### `sandbox-runner`

- единственная точка для file/shell execution;
- работает с project workspace;
- запускает disposable task sessions;
- может иметь доступ к Docker API при необходимости.

### `postgres`

- основное хранилище данных.

### `redis`

- очередь job-ов и realtime coordination.

## 4. Главное правило безопасности

Команды агента не должны исполняться:

- в `web`;
- в `api`;
- в `worker`, если это изменяет project runtime напрямую.

`worker` должен оркестрировать выполнение, а не быть конечной средой исполнения.

## 5. Dev topology

```mermaid
flowchart LR
  U["Developer / Browser"] --> W["web"]
  W --> A["api"]
  A --> P["postgres"]
  A --> R["redis"]
  A --> K["worker"]
  K --> S["sandbox-runner"]
  S --> V["project workspace volume"]
  S --> T["task runtime"]
```

## 6. Volumes

Рекомендуемые volume/bind mounts:

- `postgres_data`
- `redis_data` опционально
- `project_workspaces`
- `artifacts_data`
- `sandbox_cache`

В dev-режиме допустим bind mount исходников приложения:

- `./web -> /app`
- `./api -> /app`
- `./worker -> /app`

Но project workspace агента лучше держать отдельно от исходников самого продукта.

## 7. Networks

Достаточно одной внутренней сети:

- `agent_net`

Если позже появится reverse proxy или внешние сервисы, можно добавить разделение на:

- `public_net`
- `private_net`

Для MVP одна сеть достаточна.

## 8. Workspace strategy

Для MVP рекомендую:

- хранить agent project workspaces в отдельном volume;
- не смешивать их с исходниками платформы;
- передавать workspace path только через backend/runtime сервисы.

Пример структуры внутри volume:

- `/workspaces/<project_id>/repo`
- `/workspaces/<project_id>/artifacts`
- `/workspaces/<project_id>/tmp`

## 9. Sandbox strategy

На старте `sandbox-runner` можно сделать как отдельный сервис с API или внутренним RPC-контрактом.

Он должен уметь:

- list/read/write files;
- execute shell command;
- stream stdout/stderr;
- enforce cwd/path boundaries;
- применять timeouts.

Позже он может эволюционировать в:

- disposable container launcher;
- isolated microVM runner;
- remote execution node.

## 10. Docker socket policy

Если нужен Docker API для task containers:

- docker socket монтируется только в `sandbox-runner`;
- ни `web`, ни `api`, ни `worker` не должны иметь прямой доступ к socket;
- runner должен использовать allowlist образов и runtime profiles.

## 11. Runtime profiles

Минимальные профили:

- `safe-readonly`
- `workspace-edit`
- `dev-exec`

Эти профили должны учитываться и в БД, и в backend policy, и в sandbox execution.

## 12. Dev startup

Ожидаемый сценарий:

1. заполнить `.env`
2. выполнить `docker compose up --build`
3. открыть web UI
4. backend подключается к БД и Redis
5. worker принимает job-ы
6. sandbox-runner выполняет agent tools

## 13. Что важно не делать

- не класть project execution в `api`;
- не шарить один `node_modules` на все контейнеры;
- не выполнять install/build/test внутри контейнера UI;
- не использовать один и тот же volume и для платформы, и для workspace проекта.

## 14. Состав bootstrap

Для стартового skeleton достаточно:

- `docker-compose.yml`
- `.env.example`
- `web/Dockerfile`
- `api/Dockerfile`
- `worker/Dockerfile`
- `docker/sandbox-runner.Dockerfile`

## 15. Следующий шаг

После этого документа можно:

1. поднять bootstrap compose stack;
2. заскелетить `web/api/worker`;
3. затем добавить `sandbox-runner` контракт и первые endpoints.
