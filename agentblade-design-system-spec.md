# AgentBlade: спецификация дизайн-системы

Источник правды: `design-system.html`. Эта спецификация описывает, как сверстать веб-интерфейс ИИ-агента AgentBlade в стиле выбранного логотипа AB-02 / violet blade.

## 1. Образ бренда

AgentBlade - это веб-интерфейс ИИ-агента для создания проектов, написания кода, ревью и ведения задач. Интерфейс должен ощущаться как рабочая консоль разработчика с характером клинка: темный графитовый холст, металлическая геометрия, фиолетовый неон бренда и холодный циан для действий агента.

Не делать маркетинговую страницу, игровую панель или generic AI assistant. Основная метафора: "агент работает с кодом, режет задачу на шаги и показывает ход выполнения".

## 2. CSS-токены

Использовать токены как основу темы. Не заменять их дефолтными Tailwind/Bootstrap цветами.

```css
:root {
  --bg: oklch(9% 0.026 265);
  --surface: oklch(14% 0.034 260);
  --surface-2: oklch(18% 0.046 260);
  --surface-3: oklch(22% 0.052 260);
  --fg: oklch(95% 0.012 230);
  --muted: oklch(70% 0.032 240);
  --soft: oklch(58% 0.04 245);
  --border: rgba(170, 235, 255, 0.16);
  --border-strong: rgba(180, 128, 255, 0.42);
  --accent: oklch(70% 0.23 310);
  --accent-cyan: oklch(78% 0.16 205);
  --success: oklch(73% 0.18 155);
  --warn: oklch(78% 0.16 92);
  --danger: oklch(66% 0.22 25);
  --shadow: 0 26px 80px rgba(0, 0, 0, 0.36);
  --radius: 8px;
  --font-display: "Space Grotesk", "Söhne", "Avenir Next", -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
  --font-body: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
  --font-mono: "JetBrains Mono", "IBM Plex Mono", ui-monospace, Menlo, monospace;
}
```

Правила цвета:
- `--accent` использовать для бренда, активного выбранного состояния, blade mode и ключевых акцентов.
- `--accent-cyan` использовать для основного действия агента: запуск, отправка, прогресс, фокус формы.
- `--success`, `--warn`, `--danger` использовать только для статусов.
- Не заливать весь интерфейс неоном. Неон должен подсвечивать состояние или действие, а не быть фоном каждой карточки.

## 3. Типографика

Display: `var(--font-display)`. Body: `var(--font-body)`. Код, статусы, ID, технические метки: `var(--font-mono)`.

Размеры:
- H1: `clamp(42px, 7vw, 78px)`, line-height около `0.98`, letter-spacing `-0.03em`.
- H2: 28-32px, display font, letter-spacing `-0.015em`.
- H3: 18-22px, display font.
- Body: 15-17px, line-height `1.5-1.6`.
- Kicker/status labels: 11-12px, mono, uppercase, letter-spacing `0.08em-0.12em`.

Все uppercase-лейблы должны иметь увеличенный трекинг. Не использовать emoji как иконки.

## 4. Layout

Базовый контейнер: `width: min(1440px, calc(100% - 32px)); margin: 0 auto;`.

Основная сетка:
- 12 колонок.
- Gap 18px на desktop, 12px на mobile.
- Панели и компоненты строить через spans: 3, 4, 5, 6, 7, 8, 12 колонок.

Breakpoints:
- До 1120px: topbar и hero становятся одноколоночными, span 3-8 превращаются в span 6.
- До 720px: все spans становятся span 12, чат-форма в одну колонку, swatches в 2 колонки.

Форма элементов:
- Основной радиус: 8px.
- Кнопки/инпуты/малые панели: 6px.
- Не использовать большие мягкие radii 20-32px. Стиль должен быть рубленым и технологичным.

## 5. Brand mark

В интерфейсе знак AgentBlade показывать как компактный квадрат 44x44:
- темная металлическая подложка;
- буква `A` жирным display-шрифтом;
- диагональный blade-штрих под углом около `-33deg`;
- фиолетовый glow + циановый блик.

Знак не должен быть иллюстрацией на весь экран. Это product mark в topbar, side nav, splash/loading, empty state.

## 6. Компоненты

### Topbar

Содержит:
- brand mark + `AgentBlade`;
- подзаголовок `AI coding agent`;
- nav tabs;
- toolbar: command button, secondary action, primary action.

Topbar фон: `var(--surface)` с прозрачностью/blur. Border: `var(--border)`. Radius: 8px.

### Tabs

Tab container:
- display flex;
- gap 6px;
- padding 4px;
- фон `rgba(7, 10, 18, .72)`;
- border `var(--border)`;
- radius 7px.

Tab item:
- min-height 38px;
- radius 5px;
- padding 0 13px;
- muted text by default.

Selected tab:
- текст `var(--fg)`;
- фон с фиолетовым полупрозрачным градиентом;
- subtle inset border + glow.

Tabs должны иметь `aria-selected`.

### Buttons

Base button:
- min-height 44px;
- padding 0 15px;
- border `var(--border)`;
- radius 6px;
- font weight 800, size 13px;
- hover: translateY(-1px), border becomes cyan-tinted.

Primary:
- использовать фиолетово-циановый diagonal gradient;
- белый текст;
- glow умеренный.

Danger:
- border и text через `--danger`;
- фон с легкой danger-тональностью.

Icon button:
- 44x44;
- использовать текстовый символ или SVG icon, но не emoji.

### Forms

Inputs/select/textarea:
- width 100%;
- min-height 44px;
- border rgba cyan 0.18;
- background `rgba(7, 10, 18, .68)`;
- radius 6px;
- padding 11-12px.

Focus:
- border cyan stronger;
- box-shadow `0 0 0 3px rgba(0, 225, 255, .1)`.

Labels:
- muted;
- 12px;
- weight 800;
- letter-spacing `0.02em`.

Textarea min-height 108px, vertical resize allowed.

### Modal

Backdrop:
- fixed inset 0;
- `rgba(1, 3, 9, .72)`;
- blur 8px.

Modal:
- max width 560px;
- background dark linear gradient;
- border `var(--border-strong)`;
- radius 8px;
- shadow + mild violet glow.

Close button:
- 38x38;
- border `var(--border)`;
- radius 6px.

Behavior:
- open/close by state class;
- close on backdrop click;
- close button has `aria-label`.

### Chat

Chat layout:
- grid rows: header, messages, input;
- min-height 520px;
- dark inner surface;
- border cyan transparent;
- radius 8px.

Messages:
- container max-height около 360px, scrollable;
- gap 12px;
- agent message aligned left, user message aligned right;
- message max-width 82%.

Agent message:
- фиолетово-графитовый gradient;
- subtle inset violet border.

User message:
- темно-синий/графитовый фон.

Input form:
- grid `1fr auto`;
- на mobile - одна колонка.

Behavior:
- отправка добавляет user message;
- агент добавляет ответ/статус;
- scroll to bottom после отправки.

### Tasks

Task row:
- grid columns `auto 1fr auto`;
- gap 12px;
- padding 12px;
- border rgba cyan 0.12;
- radius 6px;
- dark surface.

Checkbox:
- 18x18;
- accent color cyan.

Task includes:
- title;
- small description;
- status pill.

Statuses:
- `готово` -> success;
- `в работе` / `пишет код` -> accent-cyan;
- `далее` / `ожидает` -> warn;
- `ошибка` -> danger.

### Settings panel

Настройки должны быть компактными и похожими на часть рабочей консоли, а не отдельную админку.

Обязательные группы:
- режим поведения агента;
- подтверждение перед коммитом;
- лимиты контекста/итераций;
- рабочая ветка;
- уведомления;
- подробные логи.

Switch:
- track 48x28;
- knob 20x20;
- checked state uses cyan fill/glow.

### Pills and Status

Pill:
- inline-flex;
- min-height 30px;
- padding 0 10px;
- border radius 999px;
- mono uppercase 11px;
- dot 7x7 with glow.

Pill dot color comes from `--dot`.

### Code panel

Use for snippets, file previews, generated code, logs.

Structure:
- dark almost-black background;
- header with filename/status;
- header mono uppercase 11px;
- `pre` with mono 13px, line-height 1.55;
- horizontal scroll allowed.

## 7. Required product screens

When implementing the real AgentBlade web app, minimum surfaces:

1. Project workspace
   - topbar;
   - chat with AgentBlade;
   - file tree or changed files;
   - task list/status;
   - code/log panel.

2. New project modal
   - project name;
   - prompt/goal;
   - mode selection;
   - primary action `Создать проект`.

3. Settings panel
   - behavior mode;
   - safety confirmations;
   - limits;
   - branch;
   - notifications.

4. Tasks view
   - list of tasks;
   - filters/status tabs;
   - progress;
   - empty state.

## 8. Interactions

Must implement:
- tab switching with `aria-selected`;
- modal open/close;
- toast/status notification;
- chat message submit;
- task checkbox state;
- settings switches;
- form focus and validation states.

Nice to have:
- command button `⌘K`;
- copy-to-clipboard for tokens/code;
- progress bars for agent stages;
- keyboard Escape closes modal.

## 9. Доступность

Minimum requirements:
- all buttons are real `<button>`;
- inputs have labels;
- modal has `role="dialog"` and `aria-modal="true"`;
- close buttons have `aria-label`;
- toast uses `role="status"` and `aria-live="polite"`;
- selected tabs use `aria-selected`;
- text contrast must stay readable on dark backgrounds;
- hit targets at least 44px for primary controls.

## 10. Адаптивное поведение

Desktop:
- dense workspace;
- chat and tasks/code can sit side by side;
- topbar horizontal.

Tablet:
- topbar wraps;
- 12-column grid becomes 2-column where possible;
- chat remains prominent.

Mobile:
- all major sections stack;
- chat input button moves below input if needed;
- task row becomes two-column;
- no horizontal scroll.

## 11. Что нельзя делать

- Do not use default indigo/purple Tailwind palette instead of tokens.
- Do not use emoji icons.
- Do not create beige/cream/pastel AI assistant style.
- Do not make oversized rounded cards.
- Do not turn the interface into a landing page.
- Do not flood every card with gradients/glows.
- Do not invent fake metrics like `10x faster` or `99.9%`.
- Do not use placeholder copy such as `Feature One`, `Lorem ipsum`, `Sample`.

## 12. Инструкция для ИИ-агента-верстальщика

Build from `design-system.html` first. Reuse its tokens, component classes, states and responsive rules. If building in React/Vue/Svelte, convert the HTML examples into components without changing the visual contract.

Preferred component names:
- `Topbar`
- `BrandMark`
- `Tabs`
- `Button`
- `IconButton`
- `Field`
- `Switch`
- `Modal`
- `Toast`
- `AgentChat`
- `TaskList`
- `StatusPill`
- `CodePanel`
- `SettingsPanel`

The first implementation pass should prioritize product realism: workspace, chat, tasks, settings, modal and working state changes.
