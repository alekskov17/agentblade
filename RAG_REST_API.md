# RAG REST API For IDE Integration

Документ описывает внешний REST-контур для подключения browser IDE к RAG этого проекта.

Базовый URL API:

- локально: `http://localhost:4000/api`
- все пути ниже указаны относительно `/api`

## 1. Назначение

IDE может:

- зарегистрировать или обновить внешний проект;
- отправлять изменения файлов по одному;
- отправлять изменения пачками;
- удалять файлы из индекса;
- делать semantic search по проекту;
- управлять project-scoped ключом для внешнего доступа.

Сервер сам делает:

- chunking;
- embeddings;
- upsert индекса;
- удаление чанков удалённых файлов;
- project-level разграничение доступа по ключам.

Конфигурация embeddings:

- `RAG_EMBEDDING_PROVIDER=ollama` -> `OLLAMA_EMBEDDING_MODEL=nomic-embed-text`
- `RAG_EMBEDDING_PROVIDER=openai` -> `OPENAI_EMBEDDING_MODEL=text-embedding-3-small`

## 2. Auth Model

Есть 2 уровня ключей.

### 2.1 Bootstrap key

Используется только для регистрации или обновления внешнего проекта:

- `POST /rag/external/projects/upsert`

Заголовок:

- `x-rag-api-key: <bootstrap-key>`

Имя заголовка можно изменить через `RAG_EXTERNAL_API_KEY_HEADER`.

### 2.2 Project key

Используется для project-scoped вызовов:

- `POST /rag/external/projects/:projectId/files`
- `POST /rag/external/projects/:projectId/files/batch`
- `POST /rag/external/projects/:projectId/files/deleted`
- `POST /rag/external/projects/:projectId/search`

Заголовок:

- `x-rag-project-key: <project-key>`

Имя заголовка можно изменить через `RAG_EXTERNAL_PROJECT_API_KEY_HEADER`.

Важно:

- сервер хранит только `SHA-256` hash project key;
- исходный ключ после установки прочитать обратно нельзя;
- при ротации нужно сразу сохранить новый ключ в IDE.

## 3. Integration Flow

Рекомендуемый порядок интеграции для IDE:

1. Зарегистрировать внешний проект через `upsert`.
2. Получить `projectId` и `sourceId`.
3. Сохранить `projectId` и `project key` в настройках IDE.
4. На событие `file saved` вызывать single-file ingest.
5. На массовую синхронизацию вызывать batch ingest.
6. На удаление файла вызывать delete endpoint.
7. Для поиска по коду вызывать search endpoint.

Если проект создан во внутреннем UI, а не через внешний `upsert`, то в качестве видимого `external id`
по умолчанию используется `slug` проекта. Его можно увидеть на странице `RAG Projects`.

## 4. Endpoints

### 4.1 Upsert External Project

`POST /rag/external/projects/upsert`

Назначение:

- создать или обновить внешний IDE-проект;
- создать `projectId`, если проекта ещё нет;
- создать или обновить `kind=ide` knowledge source;
- задать project key на уровне проекта.

Headers:

```http
x-rag-api-key: <bootstrap-key>
Content-Type: application/json
```

Body:

```json
{
  "externalProjectId": "ide-project-42",
  "provider": "browser-ide",
  "name": "Frontend Workspace",
  "description": "Main frontend IDE project",
  "rootPath": "/workspace",
  "slug": "frontend-workspace",
  "projectApiKey": "ragpk_my_project_secret_key"
}
```

Поля:

- `externalProjectId` — внешний идентификатор проекта в IDE;
- `provider` — имя интегратора, например `browser-ide`;
- `name` — имя проекта внутри RAG платформы;
- `description` — опционально;
- `rootPath` — логический root path для source;
- `slug` — опциональный slug проекта;
- `projectApiKey` — project-scoped ключ. Обязателен при первом создании проекта.

Response:

```json
{
  "projectId": "3d5d95c0-58a6-45ec-bc14-5b95fb1c8fdb",
  "projectSlug": "frontend-workspace",
  "sourceId": "73f29b2e-f9df-4c0c-a4bd-778817ab8e40",
  "created": true,
  "sourceCreated": true,
  "projectApiKeyUpdated": true
}
```

### 4.2 Ingest One File

`POST /rag/external/projects/:projectId/files`

Назначение:

- отправить один файл после сохранения в IDE.

Headers:

```http
x-rag-project-key: <project-key>
Content-Type: application/json
```

Body:

```json
{
  "path": "src/components/App.tsx",
  "language": "typescript",
  "content": "export function App() { return <div>Hello</div>; }"
}
```

`language` можно не передавать. Сервер сам попытается определить язык по расширению файла.

Response, если файл не изменился:

```json
{
  "skipped": true,
  "fileId": "5e02626f-4599-438a-9bfe-d09b84cb099d"
}
```

Response, если файл переиндексирован:

```json
{
  "skipped": false,
  "fileId": "5e02626f-4599-438a-9bfe-d09b84cb099d",
  "chunkCount": 4
}
```

### 4.3 Ingest File Batch

`POST /rag/external/projects/:projectId/files/batch`

Назначение:

- первичная синхронизация проекта;
- массовая отправка изменившихся файлов;
- синхронизация после branch switch или reconnect.

Headers:

```http
x-rag-project-key: <project-key>
Content-Type: application/json
```

Body:

```json
{
  "files": [
    {
      "path": "src/main.tsx",
      "language": "typescript",
      "content": "import React from 'react';"
    },
    {
      "path": "README.md",
      "content": "# Project"
    }
  ]
}
```

Response:

```json
{
  "projectId": "3d5d95c0-58a6-45ec-bc14-5b95fb1c8fdb",
  "total": 2,
  "skipped": 1,
  "indexed": 1,
  "items": [
    {
      "path": "src/main.tsx",
      "skipped": false,
      "fileId": "f6cb8a88-cbeb-4783-a6ad-d5f6b6fef173",
      "chunkCount": 2
    },
    {
      "path": "README.md",
      "skipped": true,
      "fileId": "8bd8a1f8-6d08-497f-8364-f54bcb04c6b5"
    }
  ]
}
```

### 4.4 Delete Files

`POST /rag/external/projects/:projectId/files/deleted`

Назначение:

- удалить файлы из индекса после удаления или rename в IDE.

Headers:

```http
x-rag-project-key: <project-key>
Content-Type: application/json
```

Body:

```json
{
  "paths": [
    "src/old-file.ts",
    "docs/legacy.md"
  ]
}
```

Response:

```json
{
  "deletedCount": 2
}
```

### 4.5 Search

`POST /rag/external/projects/:projectId/search`

Назначение:

- semantic search по индексированным файлам проекта;
- использовать в IDE для command palette, code assistant context lookup, file discovery.

Headers:

```http
x-rag-project-key: <project-key>
Content-Type: application/json
```

Body:

```json
{
  "query": "where is project key configured for external rag",
  "limit": 5
}
```

Response:

```json
{
  "items": [
    {
      "id": "9a2cb6fd-bcec-4be7-95c4-89cc9d3d1888",
      "content": "async setExternalProjectApiKey(projectId: string, projectApiKey: string) { ... }",
      "symbolName": null,
      "startLine": 210,
      "endLine": 260,
      "path": "api/src/rag/rag.service.ts",
      "language": "typescript",
      "distance": 0.1427
    }
  ]
}
```

Примечание:

- меньше `distance` обычно означает более высокую релевантность;
- сервер уже отбрасывает перекрывающиеся чанки внутри одного файла.

## 5. Internal Project Key Management

Эти endpoints нужны не IDE, а внутреннему UI/админке.

### Set key manually

`POST /rag/projects/:projectId/external-auth`

Body:

```json
{
  "projectApiKey": "ragpk_new_secret_key"
}
```

### Regenerate key

`POST /rag/projects/:projectId/external-auth/regenerate`

Response:

```json
{
  "projectId": "3d5d95c0-58a6-45ec-bc14-5b95fb1c8fdb",
  "projectApiKey": "ragpk_8cc1d5dfb8d30d1d39d47d1b5df4...",
  "generated": true
}
```

### Clear key

`DELETE /rag/projects/:projectId/external-auth`

Response:

```json
{
  "projectId": "3d5d95c0-58a6-45ec-bc14-5b95fb1c8fdb",
  "cleared": true,
  "hasProjectApiKey": false
}
```

## 6. IDE Event Mapping

Рекомендуемое сопоставление событий IDE и вызовов API:

- `projectOpened`:
  - `upsert external project`
- `fileSaved`:
  - `ingest one file`
- `manyFilesChanged`:
  - `ingest batch`
- `fileDeleted`:
  - `files/deleted`
- `projectSearchRequested`:
  - `search`

## 7. Error Cases

### `401 Unauthorized`

Причины:

- не передан bootstrap key;
- не передан project key;
- передан неправильный project key;
- у проекта очищен ключ.

### `404 Not Found`

Причины:

- неверный `projectId`;
- knowledge source ещё не создан;
- IDE использует не тот backend URL.

### `400 Bad Request`

Причины:

- пустой `path`;
- слишком короткий `projectApiKey`;
- неверный формат payload.

### `409/500` при создании проекта

Если создание проекта через внутренний UI не проходит, часто причина в занятом `slug`.

## 8. cURL Examples

### Create or update external project

```bash
curl -sS -X POST http://localhost:4000/api/rag/external/projects/upsert \
  -H 'Content-Type: application/json' \
  -H 'x-rag-api-key: bootstrap-secret' \
  -d '{
    "externalProjectId": "ide-42",
    "provider": "browser-ide",
    "name": "Frontend Workspace",
    "rootPath": "/workspace",
    "slug": "frontend-workspace",
    "projectApiKey": "ragpk_frontend_workspace_secret"
  }'
```

### Send one file

```bash
curl -sS -X POST http://localhost:4000/api/rag/external/projects/PROJECT_ID/files \
  -H 'Content-Type: application/json' \
  -H 'x-rag-project-key: ragpk_frontend_workspace_secret' \
  -d '{
    "path": "src/App.tsx",
    "content": "export function App() { return null; }"
  }'
```

### Batch sync

```bash
curl -sS -X POST http://localhost:4000/api/rag/external/projects/PROJECT_ID/files/batch \
  -H 'Content-Type: application/json' \
  -H 'x-rag-project-key: ragpk_frontend_workspace_secret' \
  -d '{
    "files": [
      { "path": "src/App.tsx", "content": "export function App() { return null; }" },
      { "path": "README.md", "content": "# Frontend Workspace" }
    ]
  }'
```

### Search

```bash
curl -sS -X POST http://localhost:4000/api/rag/external/projects/PROJECT_ID/search \
  -H 'Content-Type: application/json' \
  -H 'x-rag-project-key: ragpk_frontend_workspace_secret' \
  -d '{
    "query": "where is rag project key generated",
    "limit": 5
  }'
```

## 9. Recommended Minimal IDE Implementation

Минимум, который нужен в IDE:

1. Экран настроек подключения:
   - API base URL
   - bootstrap key
   - external project id
   - project key
2. Локальное хранение `projectId` после `upsert`
3. Hook на `save file`
4. Hook на `delete file`
5. Команда `Search in project via RAG`

## 10. Current Limitations

Сейчас API не умеет:

- branch-aware indexing;
- namespace search по веткам;
- webhook callbacks после batch ingest;
- async job id для batch операций;
- keyword + vector hybrid search;
- quote/citation response format для IDE answer generation.

Если это понадобится, следующий слой расширения логично строить поверх текущего `projectId`.
