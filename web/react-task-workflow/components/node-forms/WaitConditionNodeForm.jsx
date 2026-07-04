import React, { useState } from "react";

export function WaitConditionNodeForm({ config, mcpServers, patchNodeConfig, hasNodeFieldIssue }) {
  const servers = Array.isArray(mcpServers) ? mcpServers : [];
  const serverNames = servers.map((s) => String(s.name || s.serverName || "").trim()).filter(Boolean);

  const poll = config.poll && typeof config.poll === "object" ? config.poll : {};
  const patchPoll = (patch) => patchNodeConfig({ poll: { ...poll, ...patch } });

  const [pollArgsText, setPollArgsText] = useState(() =>
    poll.args ? JSON.stringify(poll.args, null, 2) : ""
  );
  const [pollArgsError, setPollArgsError] = useState("");

  const parsePollArgs = (text) => {
    setPollArgsText(text);
    const trimmed = text.trim();
    if (!trimmed) {
      setPollArgsError("");
      patchPoll({ args: undefined });
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed !== "object" || Array.isArray(parsed) || parsed === null) {
        setPollArgsError("Ожидается JSON объект {}");
        return;
      }
      setPollArgsError("");
      patchPoll({ args: parsed });
    } catch (e) {
      setPollArgsError(e.message || "Невалидный JSON");
    }
  };

  return (
    <>
      {/* ── POLL ────────────────────────────────────────────── */}
      <div className="workflow-builder-field workflow-builder-field-full" style={{ borderBottom: "1px solid rgba(142,235,255,0.08)", paddingBottom: 12, marginBottom: 4 }}>
        <div style={{ font: "700 11px/1 var(--font-mono,monospace)", letterSpacing: "0.08em", color: "rgba(151,234,255,0.7)", textTransform: "uppercase", marginBottom: 6 }}>
          Опрос — чем проверять готовность
        </div>
        <div className="workflow-builder-hint" style={{ marginBottom: 10 }}>
          Предыдущий agent_loop уже запустил операцию. Здесь — какой инструмент вызывать для проверки на каждом интервале.
        </div>

        <label className="workflow-builder-label">MCP сервер</label>
        {serverNames.length > 0 ? (
          <select
            className="workflow-builder-inline-select"
            style={{ width: "100%", marginBottom: 8 }}
            value={String(poll.server || "")}
            onChange={(e) => patchPoll({ server: e.target.value || undefined })}
          >
            <option value="">— выбрать сервер —</option>
            {serverNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        ) : (
          <input
            className="workflow-builder-input"
            placeholder="portainer"
            value={String(poll.server || "")}
            onChange={(e) => patchPoll({ server: e.target.value || undefined })}
            style={{ marginBottom: 8 }}
          />
        )}

        <label className="workflow-builder-label">Инструмент</label>
        <input
          className="workflow-builder-input"
          placeholder="list_services"
          value={String(poll.tool || "")}
          onChange={(e) => patchPoll({ tool: e.target.value || undefined })}
          style={{ marginBottom: 8 }}
        />

        <label className="workflow-builder-label">Аргументы (JSON)</label>
        <textarea
          className="workflow-builder-textarea"
          rows={3}
          placeholder={'{\n  "endpointId": "{{workflow.state.endpointId}}"\n}'}
          value={pollArgsText}
          onChange={(e) => parsePollArgs(e.target.value)}
        />
        {pollArgsError && (
          <div style={{ color: "#ff6b6b", font: "500 11px/1.4 var(--font-body,sans-serif)", marginTop: 4 }}>
            {pollArgsError}
          </div>
        )}
        <div className="workflow-builder-hint">Поддерживаются шаблоны <code>{"{{workflow.state.X}}"}</code></div>

        <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
          <div style={{ flex: 1 }}>
            <label className="workflow-builder-label">Интервал (сек)</label>
            <input
              type="number"
              min={5}
              max={300}
              className="workflow-builder-input"
              placeholder="30"
              value={poll.intervalSeconds ?? ""}
              onChange={(e) => {
                const v = Number(e.target.value);
                patchPoll({ intervalSeconds: v > 0 ? v : undefined });
              }}
            />
          </div>
          <div style={{ flex: 1 }}>
            <label className="workflow-builder-label">Таймаут (сек)</label>
            <input
              type="number"
              min={30}
              max={3600}
              className="workflow-builder-input"
              placeholder="600"
              value={poll.timeoutSeconds ?? ""}
              onChange={(e) => {
                const v = Number(e.target.value);
                patchPoll({ timeoutSeconds: v > 0 ? v : undefined });
              }}
            />
          </div>
        </div>
      </div>

      {/* ── CHECK PROMPT ────────────────────────────────────── */}
      <div className="workflow-builder-field workflow-builder-field-full" style={{ borderBottom: "1px solid rgba(142,235,255,0.08)", paddingBottom: 12, marginBottom: 4 }}>
        <div style={{ font: "700 11px/1 var(--font-mono,monospace)", letterSpacing: "0.08em", color: "rgba(151,234,255,0.7)", textTransform: "uppercase", marginBottom: 6 }}>
          Промт для проверки
        </div>
        <div className="workflow-builder-hint" style={{ marginBottom: 8 }}>
          Что проверять в результате опроса. Модель получит результат <code>{poll.tool || "инструмента"}</code> и ответит <strong>READY</strong> / <strong>NOT_READY</strong> / <strong>FAILED</strong>.
        </div>

        <textarea
          className="workflow-builder-textarea"
          rows={4}
          placeholder={"Проверь что сервис my-stack запущен и работает.\nОтветь READY если сервис активен, NOT_READY если ещё запускается, FAILED если ошибка."}
          value={String(config.checkPrompt || "")}
          onChange={(e) => patchNodeConfig({ checkPrompt: e.target.value || undefined })}
        />
        <div className="workflow-builder-hint" style={{ marginTop: 4 }}>
          На каждом интервале модель смотрит на свежий результат и решает: готово, ждём ещё, или ошибка.
        </div>
      </div>

      {/* ── JUDGE MODEL ─────────────────────────────────────── */}
      <div className="workflow-builder-field workflow-builder-field-full" style={{ borderBottom: "1px solid rgba(142,235,255,0.08)", paddingBottom: 12, marginBottom: 4 }}>
        <label className="workflow-builder-label">Модель для проверки (опционально)</label>
        <input
          className="workflow-builder-input"
          placeholder="gpt-4.1-mini"
          value={String(config.judgeModel || "")}
          onChange={(e) => patchNodeConfig({ judgeModel: e.target.value || undefined })}
        />
        <div className="workflow-builder-hint">По умолчанию gpt-4.1-mini — быстрая и дешёвая для простой проверки.</div>
      </div>

      {/* ── STORE AS ────────────────────────────────────────── */}
      <div className="workflow-builder-field workflow-builder-field-full">
        <label className="workflow-builder-label">Сохранить результат как</label>
        <input
          className="workflow-builder-input"
          placeholder="waitResult"
          value={String(config.storeAs || "")}
          onChange={(e) => patchNodeConfig({ storeAs: e.target.value || undefined })}
        />
        <div className="workflow-builder-hint">
          Ключ в workflow state. Читать через <code>{"{{workflow.state.waitResult}}"}</code> в следующем узле.
        </div>
      </div>
    </>
  );
}
