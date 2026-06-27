import React from "react";

function emptyRoute() {
  return { edgeKey: "", label: "", description: "" };
}

export function LlmRouterNodeForm({ config, patchNodeConfig, hasNodeFieldIssue }) {
  const routes = Array.isArray(config.routes) && config.routes.length
    ? config.routes
    : [emptyRoute(), emptyRoute()];

  const patchRoute = (index, field, value) => {
    const next = routes.map((r, i) => (i === index ? { ...r, [field]: value } : r));
    patchNodeConfig({ routes: next });
  };

  const addRoute = () => patchNodeConfig({ routes: [...routes, emptyRoute()] });

  const removeRoute = (index) => {
    if (routes.length <= 2) return;
    patchNodeConfig({ routes: routes.filter((_, i) => i !== index) });
  };

  return (
    <>
      <div className="workflow-builder-field workflow-builder-field-full">
        <label className="workflow-builder-label">Инструкция для маршрутизации</label>
        <textarea
          className="workflow-builder-textarea"
          rows={3}
          placeholder="Выбери маршрут исходя из того, требует ли запрос поиска в интернете или достаточно прямого ответа."
          value={String(config.prompt || "")}
          onChange={(e) => patchNodeConfig({ prompt: e.target.value || undefined })}
        />
        <div className="workflow-builder-hint">
          Подсказка модели о принципе выбора маршрута. Если не заполнено — модель ориентируется только на описания маршрутов.
        </div>
      </div>

      <div className="workflow-builder-field workflow-builder-field-full">
        <label className="workflow-builder-label">Маршруты</label>
        <div className="workflow-builder-hint" style={{ marginBottom: 8 }}>
          Каждый маршрут соответствует исходящему ребру графа. Значение <strong>Ключ ребра</strong> должно совпадать
          с полем <code>key</code> ребра в редакторе. Модель выберет один из маршрутов и workflow перейдёт по нужному ребру.
        </div>

        {routes.map((route, index) => (
          <div
            key={index}
            style={{
              border: "1px solid var(--color-border, #e2e8f0)",
              borderRadius: 6,
              padding: "10px 12px",
              marginBottom: 8,
              background: "var(--color-surface-subtle, #f8fafc)",
            }}
          >
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
              <div style={{ flex: 1 }}>
                <label className="workflow-builder-label" style={{ fontSize: 11 }}>
                  Ключ ребра
                </label>
                <input
                  className={`workflow-builder-input${hasNodeFieldIssue?.(`routes.${index}.edgeKey`) ? " workflow-builder-input-error" : ""}`}
                  placeholder="to_loop"
                  value={route.edgeKey || ""}
                  onChange={(e) => patchRoute(index, "edgeKey", e.target.value)}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label className="workflow-builder-label" style={{ fontSize: 11 }}>
                  Название
                </label>
                <input
                  className="workflow-builder-input"
                  placeholder="Агент с поиском"
                  value={route.label || ""}
                  onChange={(e) => patchRoute(index, "label", e.target.value)}
                />
              </div>
              {routes.length > 2 && (
                <button
                  type="button"
                  className="workflow-builder-btn-ghost"
                  style={{ marginTop: 18, flexShrink: 0 }}
                  onClick={() => removeRoute(index)}
                  title="Remove route"
                >
                  ✕
                </button>
              )}
            </div>
            <div>
              <label className="workflow-builder-label" style={{ fontSize: 11 }}>
                Описание (видит модель при выборе)
              </label>
              <input
                className="workflow-builder-input"
                placeholder="Запрос требует поиска в интернете или нескольких шагов с инструментами"
                value={route.description || ""}
                onChange={(e) => patchRoute(index, "description", e.target.value)}
              />
            </div>
          </div>
        ))}

        <button
          type="button"
          className="workflow-builder-btn-ghost"
          style={{ width: "100%", marginTop: 4 }}
          onClick={addRoute}
        >
          + Добавить маршрут
        </button>
      </div>

      <div className="workflow-builder-field">
        <label className="workflow-builder-label">Сохранить решение как</label>
        <input
          className="workflow-builder-input"
          placeholder="routerDecision"
          value={String(config.storeAs || "")}
          onChange={(e) => patchNodeConfig({ storeAs: e.target.value || undefined })}
        />
        <div className="workflow-builder-hint">
          Ключ в workflow state куда сохраняется решение модели: <code>{"{ edgeKey, reasoning }"}</code>.
          Следующие узлы могут его читать через <code>{"{{workflow.state.routerDecision.reasoning}}"}</code>.
        </div>
      </div>
    </>
  );
}
