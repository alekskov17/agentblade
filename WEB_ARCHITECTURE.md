# Web Frontend — Architecture

Актуальное описание `web/` после миграции на React. Заменяет устаревшие
`AGENT_WEB_ANALYSIS.md` / `AGENT_WEB_IMPLEMENTATION_REPORT.md` (старая vanilla-JS
реализация, удалены).

## Стек

- React 19 + TypeScript
- Vite 6 — dev server и сборка
- TanStack Query v5 — серверный стейт (запросы/мутации/кеш/инвалидация)
- Zustand v5 — клиентский UI-стейт (выбранный проект/чат/ветка, панели)
- Без React Router — роутинг на основе `window.location.pathname` в `main.tsx`

## Как раздаётся приложение

- `npm run dev` — Vite dev server на `:3001`
- `npm run build` — `tsc -b && vite build` → `web/dist`
- `npm run preview` (`server.js`) — простой Node HTTP-сервер: раздаёт `dist/`,
  отдаёт `index.html` на все SPA-роуты без расширения, генерирует `/config.js`
  с `window.__APP_CONFIG__.apiBaseUrl` из `API_BASE_URL` env (так фронт узнаёт,
  где backend API)
- `web/Dockerfile` — собирает `dist` и запускает `server.js`

## Точка входа и роутинг

`index.html` подключает (в таком порядке):
1. `/styles.css`, `/assets/task-workflow-builder.css` — статика
2. `/config.js` — рантайм-конфиг (apiBaseUrl)
3. `/assets/task-workflow-builder.js` — заранее собранный JS-бандл визуального
   builder'а графа workflow (см. ниже), глобальная переменная
   `window.TaskWorkflowVisualBuilder`
4. `/src/main.tsx` — React-приложение (`type="module"`)

`main.tsx` выбирает страницу по `pathname`:
```tsx
const Page = pathname.startsWith("/workflow-builder") ? WorkflowBuilderPage : App;
```
- `/` → `App.tsx` — основной SPA (топбар, сайдбар, чат, слайд-панели)
- `/workflow-builder?workflowId=...&projectId=...` → `WorkflowBuilderPage.tsx` —
  отдельная полноэкранная страница редактора workflow (открывается в новой
  вкладке кнопкой "Full Editor ↗")

## Структура `web/src/`

```
api/client.ts          — тонкая обёртка над fetch (get/post/patch/delete), baseURL из window.__APP_CONFIG__
app.css                — глобальные стили, design tokens (CSS variables)
store/index.ts          — единственный Zustand store: выбор проекта/чата/ветки,
                           sidebarView, composer state, slidePanel state
types/index.ts          — все доменные TS-типы (Project, Chat, Branch, Message,
                           Run, Task, TaskWorkflowDefinition/Version/Execution, ...)
hooks/                  — TanStack Query хуки, по одному файлу на домен (см. ниже)
components/              — переиспользуемые UI-компоненты верхнего уровня
  panels/                — содержимое сайдбар-панелей (по вкладкам)
  slide/                 — содержимое выезжающих справа slide-панелей
pages/
  WorkflowBuilderPage.tsx — отдельная страница builder'а workflow
```

## Хуки (`src/hooks/`) — организация по доменам

После реорганизации каждый файл — это домен: query-хуки для чтения и
mutation-хуки для записи в одном месте, без отдельного "мусорного" файла
мутаций.

| Файл | Что внутри |
|---|---|
| `useProjects.ts` | `useProjects`, `useCreateProject`, `useSaveProjectMemory`, `useSaveProjectSettings` |
| `useUserProfiles.ts` | `useUserProfiles`, `useSaveUserProfile` |
| `useChats.ts` | `useChats`, `useCreateChat`, `useDeleteChat` |
| `useBranches.ts` | `useBranches`, `useCreateBranch`, `useDeleteBranch`, `useRenameBranch` |
| `useMessages.ts` | `useMessages`, `useSendMessage`, `useDeleteMessage`, экспортирует `invalidateBranch()` — общий helper инвалидации messages/runs/tasks для ветки |
| `useRuns.ts` | `useRuns` (с адаптивным polling: быстрее, пока есть активный run), `hasActiveRun`, `useCreateRun` |
| `useTasks.ts` | `useTasks`, `useUpdateTaskStage`, `usePauseTask`, `useResumeTask` |
| `useWorkspaceTree.ts` | `useWorkspaceTree`, `useDeleteWorkspaceFile` |
| `useTaskWorkflows.ts` | Все workflow-хуки: список/одиночный (`useTaskWorkflows`, `useWorkflowById`), execution-и, MCP-каталог для builder'а (`useWorkflowBuilderMcp`), CRUD-мутации в двух вариантах сигнатур — project-scoped (для панелей/слайдов) и workflow-id-scoped (для `WorkflowBuilderPage`) |
| `useMcpServers.ts` | `useSaveMcpServer`, `useDeleteMcpServer`, `useToggleMcpServer`, `useTestMcpServer` |
| `useMcpAdapters.ts` | хуки для managed MCP adapters проекта |

Общий паттерн мутации:
```ts
export function useXxx(scopeId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload) => api.patch(`/resource/${scopeId}`, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...] }),
  });
}
```

## UI-композиция

- `App.tsx` — корневой layout: `Topbar` + `Sidebar` (с `SidebarViewSwitcher`) +
  основная область (список сообщений + `Composer`) + `SlidePanel` поверх всего
- `Sidebar.tsx` переключает `panels/*` по `sidebarView` из стора:
  `files` (`WorkspaceTree`), `memory` (`MemoryPanel`), `tasks` (`TasksPanel`),
  `profiles` (`ProfilesPanel`), `settings` (`SettingsPanel`), `lifecycle`
  (`LifecyclePanel` — task workflows runtime)
- `SlidePanel.tsx` — единая выезжающая панель, тип контента выбирается по
  `slidePanel.kind` из стора (`openSlidePanel(kind, payload)` /
  `closeSlidePanel()`), рендерит соответствующий компонент из `components/slide/`
  (детали сообщения/задачи, настройки проекта/памяти, MCP-серверы/адаптеры,
  редактор workflow и т.д.)

## Task Lifecycle / Workflow Builder

Это единственная часть фронтенда, где React не самодостаточен — визуальный
граф-редактор узлов workflow — заранее скомпилированный bundle
(`public/assets/task-workflow-builder.js` + `.css`, см. `react-task-workflow/`
и `scripts/build-task-workflow-builder.mjs`), не переписан на React намеренно
(отдельный canvas-движок). Он монтируется императивно:

```tsx
window.TaskWorkflowVisualBuilder.mount({
  element, graph, stateMap, mcp,
  onGraphChange, onValidationChange, onSelectionChange,
});
```

Используется в двух местах:
- `TaskWorkflowEditorSlide.tsx` — компактный редактор внутри slide-панели
- `WorkflowBuilderPage.tsx` — полноэкранная страница (`/workflow-builder`),
  открывается отдельной вкладкой кнопкой "Full Editor ↗"

Важные детали реализации `WorkflowBuilderPage.tsx`:
- `workflowToForm(workflow)` — единая функция чтения формы из workflow:
  берёт `editableVersion` = первая `draft`-версия из `versions[]`, иначе
  `activeVersion`
- Форма (`form` state) заполняется в одном `useEffect([workflow?.id])`
- Builder монтируется в отдельном `useEffect([workflow?.id, mcp])`, который
  читает данные напрямую через `workflowToForm(workflow)`, а не из `form`
  state — это специально, чтобы избежать stale closure (на момент монтирования
  builder'а `form` ещё мог быть пустым дефолтным значением)
- Скролл: на эту страницу глобально навешивается CSS-класс
  `body.page-scrollable` (см. `app.css`), который переопределяет
  `html, body, #root { height: 100% }` обратно на `height: auto; overflow-y: auto`
  — иначе страница не скроллится, т.к. базовый layout рассчитан на full-height
  flex-приложение

## API-эндпоинты task workflows (backend, NestJS)

Важно: ресурс называется `/task-workflows`, **не** `/task-workflow-definitions`.

```
GET    /task-workflows?projectId=...
GET    /task-workflows/:id
POST   /task-workflows
PATCH  /task-workflows/:id
POST   /task-workflows/:id/publish
POST   /task-workflows/:id/assign      body: { projectId }
DELETE /task-workflows/:id
GET    /task-workflow-executions?workflowId=...
POST   /task-workflow-executions/:id/input
```

Ответ `GET /task-workflows/:id` — данные графа лежат не в корне, а в
`activeVersion` (опубликованная версия) или в `versions[]` (включая `draft`).
`TaskWorkflowDefinition` (см. `types/index.ts`) дополнительно содержит
`status`, `currentVersionNo`, `activeVersionId`.

## Состояние миграции

Vanilla-JS реализация (`public/js/**`, `public/workflow-builder.html`) полностью
удалена — миграция на React завершена на 100%. Из старого стека намеренно
остался только `public/assets/task-workflow-builder.{js,css}` (визуальный
canvas-builder, см. выше).
