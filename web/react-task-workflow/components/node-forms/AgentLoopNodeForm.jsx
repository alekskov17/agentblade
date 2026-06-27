import React, { useMemo, useState } from "react";

export function AgentLoopNodeForm({ config, mcpServers, mcpCatalogByServer, patchNodeConfig, hasNodeFieldIssue }) {
  const [toolSearch, setToolSearch] = useState("");

  const selectedTools = useMemo(
    () => new Set(Array.isArray(config.tools) ? config.tools : []),
    [config.tools]
  );

  const allTools = useMemo(() => {
    const result = [];
    const servers = Array.isArray(mcpServers) ? mcpServers : [];
    for (const srv of servers) {
      const name = String(srv.name || srv.serverName || "").trim();
      if (!name) continue;
      const tools = mcpCatalogByServer?.[name];
      if (!Array.isArray(tools)) continue;
      for (const tool of tools) {
        const toolName = String(tool.name || tool.toolName || "").trim();
        if (!toolName) continue;
        result.push({
          serverName: name,
          toolName,
          description: String(tool.description || "").trim(),
          key: `${name}/${toolName}`,
        });
      }
    }
    return result;
  }, [mcpServers, mcpCatalogByServer]);

  const filtered = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    if (!q) return allTools;
    return allTools.filter(
      (t) => t.toolName.toLowerCase().includes(q) || t.serverName.toLowerCase().includes(q)
    );
  }, [allTools, toolSearch]);

  const grouped = useMemo(() => {
    const map = {};
    for (const item of filtered) {
      if (!map[item.serverName]) map[item.serverName] = [];
      map[item.serverName].push(item);
    }
    return map;
  }, [filtered]);

  const toggleTool = (key) => {
    const next = new Set(selectedTools);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    patchNodeConfig({ tools: next.size ? Array.from(next) : undefined });
  };

  const removeTool = (key) => {
    const next = new Set(selectedTools);
    next.delete(key);
    patchNodeConfig({ tools: next.size ? Array.from(next) : undefined });
  };

  const toggleServer = (serverName) => {
    const serverKeys = (allTools.filter((t) => t.serverName === serverName)).map((t) => t.key);
    const allSel = serverKeys.every((k) => selectedTools.has(k));
    const next = new Set(selectedTools);
    for (const k of serverKeys) {
      if (allSel) next.delete(k);
      else next.add(k);
    }
    patchNodeConfig({ tools: next.size ? Array.from(next) : undefined });
  };

  const selectedList = allTools.filter((t) => selectedTools.has(t.key));

  return (
    <>
      <div className="workflow-builder-field workflow-builder-field-full">
        <label className="workflow-builder-label">Системный промпт</label>
        <textarea
          className="workflow-builder-textarea"
          rows={4}
          placeholder="Ты автономный агент. Используй доступные инструменты чтобы выполнить задачу шаг за шагом."
          value={String(config.systemPrompt || "")}
          onChange={(e) => patchNodeConfig({ systemPrompt: e.target.value || undefined })}
        />
        <div className="workflow-builder-hint">
          Инструкция для модели внутри цикла. Когда информация собрана — модель завершает цикл и возвращает итоговый текст.
        </div>
      </div>

      <div className="workflow-builder-field workflow-builder-field-full">
        <label className="workflow-builder-label">Разрешённые инструменты</label>

        {/* Selected chips */}
        {selectedList.length > 0 && (
          <div className="workflow-builder-tool-badges" style={{ marginBottom: 8 }}>
            {selectedList.map((t) => (
              <span
                key={t.key}
                className="workflow-builder-tool-badge workflow-builder-tool-badge-read"
                style={{ cursor: "pointer", gap: 6, paddingRight: 6 }}
                title={`Убрать ${t.toolName}`}
                onClick={() => removeTool(t.key)}
              >
                {t.toolName}
                <span style={{ opacity: 0.6, fontSize: 10 }}>✕</span>
              </span>
            ))}
          </div>
        )}

        {allTools.length === 0 ? (
          <div className="workflow-builder-hint">
            Нет доступных MCP инструментов. Если ничего не выбрано — агент использует все инструменты проекта.
          </div>
        ) : (
          <div className="workflow-builder-advanced-block" style={{ padding: 0, overflow: "hidden", boxSizing: "border-box" }}>
            {/* Search */}
            <div style={{ padding: "6px 8px", borderBottom: "1px solid rgba(142,235,255,0.1)", boxSizing: "border-box" }}>
              <input
                className="workflow-builder-inline-select"
                style={{ width: "100%", minHeight: 30, padding: "0 8px", fontSize: 12, boxSizing: "border-box" }}
                placeholder="Поиск инструментов..."
                value={toolSearch}
                onChange={(e) => setToolSearch(e.target.value)}
              />
            </div>

            {/* List */}
            <div style={{ maxHeight: 200, overflowY: "auto", overflowX: "hidden" }}>
              {Object.entries(grouped).length === 0 && (
                <div className="workflow-builder-hint" style={{ padding: "8px 12px" }}>Ничего не найдено</div>
              )}
              {Object.entries(grouped).map(([serverName, tools]) => {
                const serverKeys = allTools.filter((t) => t.serverName === serverName).map((t) => t.key);
                const allSel = serverKeys.every((k) => selectedTools.has(k));
                const someSel = !allSel && serverKeys.some((k) => selectedTools.has(k));
                return (
                  <div key={serverName}>
                    {/* Server row */}
                    <div
                      onClick={() => toggleServer(serverName)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "5px 10px",
                        background: "rgba(11,18,31,0.6)",
                        borderBottom: "1px solid rgba(142,235,255,0.08)",
                        cursor: "pointer",
                        userSelect: "none",
                        boxSizing: "border-box",
                        minWidth: 0,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={allSel}
                        ref={(el) => { if (el) el.indeterminate = someSel; }}
                        onChange={() => toggleServer(serverName)}
                        onClick={(e) => e.stopPropagation()}
                        style={{ cursor: "pointer", accentColor: "#3483ff", flexShrink: 0, width: 14, height: 14 }}
                      />
                      <span style={{ font: "700 10px/1 var(--font-mono,monospace)", letterSpacing: "0.08em", color: "rgba(151,234,255,0.7)", textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
                        {serverName}
                      </span>
                      <span style={{ marginLeft: "auto", font: "600 11px/1 var(--font-body,sans-serif)", color: "rgba(223,235,255,0.4)", flexShrink: 0 }}>
                        {serverKeys.filter((k) => selectedTools.has(k)).length}/{serverKeys.length}
                      </span>
                    </div>

                    {/* Tool rows */}
                    {tools.map((tool) => {
                      const isSel = selectedTools.has(tool.key);
                      return (
                        <div
                          key={tool.key}
                          onClick={() => toggleTool(tool.key)}
                          style={{
                            display: "flex",
                            alignItems: "flex-start",
                            gap: 6,
                            padding: "5px 10px 5px 26px",
                            borderBottom: "1px solid rgba(142,235,255,0.05)",
                            cursor: "pointer",
                            background: isSel ? "rgba(52,131,255,0.1)" : "transparent",
                            transition: "background 0.1s",
                            boxSizing: "border-box",
                            minWidth: 0,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => toggleTool(tool.key)}
                            onClick={(e) => e.stopPropagation()}
                            style={{ cursor: "pointer", accentColor: "#3483ff", marginTop: 2, flexShrink: 0, width: 14, height: 14 }}
                          />
                          <div style={{ minWidth: 0, overflow: "hidden" }}>
                            <div style={{ font: "600 12px/1.3 var(--font-mono,monospace)", color: isSel ? "rgba(145,232,255,0.95)" : "rgba(223,235,255,0.85)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {tool.toolName}
                            </div>
                            {tool.description && (
                              <div style={{ font: "500 11px/1.4 var(--font-body,sans-serif)", color: "rgba(223,235,255,0.45)", marginTop: 2 }}>
                                {tool.description.length > 80 ? tool.description.slice(0, 80) + "…" : tool.description}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="workflow-builder-hint" style={{ marginTop: 4 }}>
          {selectedList.length === 0
            ? "Ничего не выбрано — агент использует все инструменты проекта."
            : `Выбрано: ${selectedList.length} инструмент${selectedList.length === 1 ? "" : selectedList.length < 5 ? "а" : "ов"}.`}
        </div>
      </div>

      <div className="workflow-builder-field">
        <label className="workflow-builder-label">Макс. итераций</label>
        <input
          type="number"
          min={1}
          max={10}
          className="workflow-builder-input"
          placeholder="5"
          value={config.maxIterations ?? ""}
          onChange={(e) => {
            const v = Number(e.target.value);
            patchNodeConfig({ maxIterations: v > 0 ? Math.min(10, v) : undefined });
          }}
        />
        <div className="workflow-builder-hint">Сколько раз модель может вызвать инструмент перед финальным ответом. По умолчанию: 5.</div>
      </div>

      <div className="workflow-builder-field">
        <label className="workflow-builder-label">Макс. токенов ответа</label>
        <input
          type="number"
          min={256}
          max={8192}
          className="workflow-builder-input"
          placeholder="4096"
          value={config.maxOutputTokens ?? ""}
          onChange={(e) => {
            const v = Number(e.target.value);
            patchNodeConfig({ maxOutputTokens: v > 0 ? v : undefined });
          }}
        />
      </div>

      <div className="workflow-builder-field">
        <label className="workflow-builder-label">Модель</label>
        <input
          className="workflow-builder-input"
          placeholder="gpt-4.1-mini"
          value={String(config.model || "")}
          onChange={(e) => patchNodeConfig({ model: e.target.value || undefined })}
        />
        <div className="workflow-builder-hint">Переопределить модель для этого узла. Пусто = модель проекта.</div>
      </div>

      <div className="workflow-builder-field">
        <label className="workflow-builder-label">Сохранить результат как</label>
        <input
          className="workflow-builder-input"
          placeholder="agentLoopResult"
          value={String(config.storeAs || "")}
          onChange={(e) => patchNodeConfig({ storeAs: e.target.value || undefined })}
        />
        <div className="workflow-builder-hint">
          Ключ в workflow state. Читать через{" "}
          <code>{"{{workflow.state.agentLoopResult.finalText}}"}</code>.
        </div>
      </div>
    </>
  );
}
