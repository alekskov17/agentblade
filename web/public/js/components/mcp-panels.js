import { escapeHtml } from "../utils.js";

export function getProjectMcpServers(project) {
  const servers = project?.projectMemory?.preferencesJson?.mcpServers;
  return Array.isArray(servers) ? servers : [];
}

function getProjectManualMcpServers(project) {
  const servers = project?.projectMemory?.preferencesJson?.mcpServersManual;
  return Array.isArray(servers) ? servers : [];
}

function getProjectGeneratedMcpServers(project) {
  const servers = project?.projectMemory?.preferencesJson?.mcpServersGenerated;
  return Array.isArray(servers) ? servers : [];
}

function getProjectSystemMcpServers(project) {
  const servers = project?.projectMemory?.preferencesJson?.mcpServersSystem;
  return Array.isArray(servers) ? servers : [];
}

function getProjectMcpAdapterIds(project) {
  const adapterIds = project?.projectMemory?.preferencesJson?.mcpAdapterIds;
  return Array.isArray(adapterIds) ? adapterIds.filter((item) => typeof item === "string" && item.trim()) : [];
}

function getGeneratedMcpServerForAdapter(project, adapterId) {
  if (!adapterId) {
    return null;
  }
  return getProjectGeneratedMcpServers(project).find((item) => item.sourceAdapterId === adapterId) || null;
}

function getManagedMcpRuntimeUrl(adapter, apiBaseUrl) {
  const base = String(apiBaseUrl || "").replace(/\/$/, "");
  return adapter?.id ? `${base}/mcp-adapters/${adapter.id}/runtime` : "";
}

function getManagedMcpConnectionHeaders(adapter) {
  if (!adapter?.id) {
    return "{}";
  }

  return JSON.stringify({
    "X-Agent-Adapter-Id": adapter.id,
  }, null, 2);
}

function getMcpServerForm(server = null) {
  return {
    name: String(server?.name || ""),
    transport: String(server?.transport || "stdio") || "stdio",
    enabled: server?.enabled !== false,
    allowWriteTools: Boolean(server?.allowWriteTools),
    timeoutMs: server?.timeoutMs == null ? "" : String(server.timeoutMs),
    sourceType: String(server?.sourceType || "manual") || "manual",
    sourceAdapterId: String(server?.sourceAdapterId || ""),
    sourceAdapterName: String(server?.sourceAdapterName || ""),
    command: String(server?.command || ""),
    args: JSON.stringify(Array.isArray(server?.args) ? server.args : [], null, 2),
    cwd: String(server?.cwd || ""),
    url: String(server?.url || ""),
    headers: JSON.stringify(server?.headers && typeof server.headers === "object" && !Array.isArray(server.headers) ? server.headers : {}, null, 2),
    env: JSON.stringify(server?.env && typeof server.env === "object" && !Array.isArray(server.env) ? server.env : {}, null, 2),
  };
}

function getMcpAdapterForm(adapter = null) {
  const settings = adapter?.settingsJson && typeof adapter.settingsJson === "object" && !Array.isArray(adapter.settingsJson)
    ? adapter.settingsJson
    : {};
  const headers = adapter?.headersJson && typeof adapter.headersJson === "object" && !Array.isArray(adapter.headersJson)
    ? adapter.headersJson
    : {};
  const rawApiKey = typeof headers["X-API-Key"] === "string" ? headers["X-API-Key"] : "";
  const rawAuthorization = typeof headers.Authorization === "string" ? headers.Authorization : "";
  const bearerToken = rawAuthorization.startsWith("Bearer ") ? rawAuthorization.slice(7).trim() : "";

  return {
    name: String(adapter?.name || ""),
    kind: String(adapter?.kind || "openapi") || "openapi",
    status: String(adapter?.status || "draft") || "draft",
    baseUrl: String(adapter?.baseUrl || ""),
    schemaUrl: String(adapter?.schemaUrl || ""),
    authType: String(adapter?.authType || "none") || "none",
    headers: JSON.stringify(headers, null, 2),
    managerEndpoint: String(settings.managerEndpoint || adapter?.baseUrl || ""),
    portainerUrl: String(settings.portainerUrl || adapter?.baseUrl || ""),
    portainerEnvironmentId: String(settings.portainerEnvironmentId || ""),
    portainerUseGateway: String(settings.portainerUseGateway || "true") !== "false",
    portainerGatewayApiVersion: String(settings.portainerGatewayApiVersion || settings.apiVersion || ""),
    portainerAuthMode: String(settings.portainerAuthMode || (rawApiKey ? "x-api-key" : bearerToken ? "bearer" : "headers-only")) || "headers-only",
    portainerApiKey: String(settings.portainerApiKey || rawApiKey || ""),
    portainerBearerToken: String(settings.portainerBearerToken || bearerToken || ""),
    apiVersion: String(settings.apiVersion || ""),
    tlsMode: String(settings.tlsMode || "https") || "https",
    tlsCertPath: String(settings.tlsCertPath || ""),
    tlsKeyPath: String(settings.tlsKeyPath || ""),
    tlsCaPath: String(settings.tlsCaPath || ""),
    tlsServerName: String(settings.tlsServerName || ""),
    readOnly: adapter?.readOnly !== false,
    notes: String(adapter?.notes || ""),
  };
}

function renderMcpServerSummary(server) {
  const badges = [
    `<span class="mcp-badge ${server.enabled === false ? "disabled" : "enabled"}">${server.enabled === false ? "disabled" : "active"}</span>`,
    `<span class="mcp-badge">${escapeHtml(server.sourceType === "adapter" ? "generated" : "manual")}</span>`,
    `<span class="mcp-badge">${escapeHtml(server.transport || "stdio")}</span>`,
  ];

  if (server.allowWriteTools) {
    badges.push('<span class="mcp-badge write">write tools</span>');
  }

  return badges.join("");
}

function renderMcpAdapterSummary(adapter, attached) {
  const badges = [
    `<span class="mcp-badge ${attached ? "enabled" : "disabled"}">${attached ? "attached" : "detached"}</span>`,
    `<span class="mcp-badge">${escapeHtml(adapter.kind || "openapi")}</span>`,
    `<span class="mcp-badge">${escapeHtml(adapter.status || "draft")}</span>`,
  ];

  if (adapter.readOnly !== false) {
    badges.push('<span class="mcp-badge enabled">read-only</span>');
  } else {
    badges.push('<span class="mcp-badge write">write-enabled</span>');
  }

  return badges.join("");
}

function renderMcpToolSummary(tool) {
  const badges = [];
  const annotations = tool?.annotations || {};

  badges.push(`<span class="mcp-badge">${escapeHtml(tool.name || "tool")}</span>`);
  badges.push(`<span class="mcp-badge ${annotations.readOnlyHint === false ? "write" : "enabled"}">${annotations.readOnlyHint === false ? "write" : "read-only"}</span>`);

  if (annotations.destructiveHint) {
    badges.push('<span class="mcp-badge disabled">destructive</span>');
  }

  return badges.join("");
}

export function renderMcpSlidePanel({
  apiBaseUrl,
  ctx,
  state,
  project,
  titleNode,
  subtitleNode,
  bodyNode,
  footNode,
  openSlidePanel,
  closeSlidePanel,
  openConfirmModal,
  el,
}) {
  if (state.slidePanel.kind === "mcp-adapters") {
    const attachedAdapterIds = getProjectMcpAdapterIds(project);
    const adapters = [...state.mcpAdapters].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    titleNode.textContent = "MCP Adapters";
    subtitleNode.textContent = project.name;
    bodyNode.innerHTML = `
      <div class="mini-card">
        <div class="item-title">Managed API Adapters</div>
        <div class="hint" style="margin-top: 4px;">Здесь будут жить ваши собственные MCP-адаптеры для любых API: Docker Swarm, CRM, billing, internal services и другие интеграции.</div>
      </div>
      <div class="mini-card">
        <div class="item-title">Project Adapter Registry</div>
        <div class="kv-grid" style="margin-top: 8px;">
          <div class="kv-row"><div class="kv-label">Adapters</div><div class="kv-value">${adapters.length}</div></div>
          <div class="kv-row"><div class="kv-label">Attached</div><div class="kv-value">${attachedAdapterIds.length}</div></div>
          <div class="kv-row"><div class="kv-label">Generated Servers</div><div class="kv-value">${getProjectGeneratedMcpServers(project).length}</div></div>
          <div class="kv-row"><div class="kv-label">Read-only</div><div class="kv-value">${adapters.filter((item) => item.readOnly !== false).length}</div></div>
        </div>
      </div>
      <div class="mcp-server-list">
        ${adapters.length ? adapters.map((adapter) => `
          <div class="mini-card mcp-server-card">
            <div class="mcp-server-head">
              <div>
                <div class="item-title">${escapeHtml(adapter.name || "unnamed adapter")}</div>
                <div class="mcp-server-meta" style="margin-top: 6px;">${renderMcpAdapterSummary(adapter, attachedAdapterIds.includes(adapter.id))}</div>
              </div>
              <div class="hint">${escapeHtml(adapter.baseUrl || adapter.schemaUrl || "No endpoint configured")}</div>
            </div>
            <div class="mcp-server-actions">
              <button class="btn secondary" data-adapter-attach="${escapeHtml(adapter.id)}">${attachedAdapterIds.includes(adapter.id) ? "Detach" : "Attach"}</button>
              <button class="btn secondary" data-adapter-settings="${escapeHtml(adapter.id)}">Settings</button>
              <button class="btn secondary" data-adapter-delete="${escapeHtml(adapter.id)}">Delete</button>
            </div>
          </div>
        `).join("") : `
          <div class="mini-card">
            <div class="item-title">No adapters yet</div>
            <div class="hint" style="margin-top: 4px;">Создай первый managed adapter для Docker Swarm, OpenAPI или любого внутреннего REST API.</div>
          </div>
        `}
      </div>
      <div class="mini-card">
        <div class="item-title">Planned Flow</div>
        <div class="hint" style="margin-top: 4px;">1. Создать adapter preset или OpenAPI adapter. 2. Настроить auth, base URL и policy. 3. Поднять managed MCP endpoint. 4. Привязать adapter к проекту как обычный MCP server.</div>
      </div>
      <div class="mini-card">
        <div class="item-title">Next Target</div>
        <div class="hint" style="margin-top: 4px;">Первый кандидат: Docker Swarm adapter с read-only tools для services, stacks, nodes и inspect-операций.</div>
      </div>
    `;
    footNode.innerHTML = `
      <div class="hint">Отдельный manager для custom adapters будет строиться поверх managed MCP layer.</div>
      <div class="row">
        <button id="mcp-adapters-close" class="btn secondary">Close</button>
        <button id="mcp-adapters-add" class="btn">Create Adapter</button>
        <button id="mcp-adapters-open-servers" class="btn secondary">Open MCP Servers</button>
      </div>
    `;
    el("mcp-adapters-close").addEventListener("click", closeSlidePanel);
    el("mcp-adapters-add").addEventListener("click", () => openSlidePanel("mcp-adapter-settings", { create: true }));
    el("mcp-adapters-open-servers").addEventListener("click", () => openSlidePanel("mcp-servers"));
    bodyNode.querySelectorAll("[data-adapter-attach]").forEach((node) => {
      node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.toggleMcpAdapterAttached(node.dataset.adapterAttach)));
    });
    bodyNode.querySelectorAll("[data-adapter-settings]").forEach((node) => {
      node.addEventListener("click", () => openSlidePanel("mcp-adapter-settings", { adapterId: node.dataset.adapterSettings }));
    });
    bodyNode.querySelectorAll("[data-adapter-delete]").forEach((node) => {
      node.addEventListener("click", () => openConfirmModal({
        title: "Delete MCP Adapter",
        subtitle: node.dataset.adapterDelete,
        message: "Delete this managed MCP adapter from the project registry?",
        confirmLabel: "Delete",
        onSubmit: () => ctx.actions.deleteMcpAdapter(node.dataset.adapterDelete),
      }));
    });
    return true;
  }

  if (state.slidePanel.kind === "mcp-adapter-settings") {
    const payload = state.slidePanel.payload || {};
    const adapters = state.mcpAdapters || [];
    const attachedAdapterIds = getProjectMcpAdapterIds(project);
    const adapter = payload.create
      ? null
      : adapters.find((item) => item.id === payload.adapterId) || null;
    const form = getMcpAdapterForm(adapter);
    const attached = adapter ? attachedAdapterIds.includes(adapter.id) : false;
    const generatedServer = adapter ? getGeneratedMcpServerForAdapter(project, adapter.id) : null;
    const managedServerName = generatedServer?.name || (adapter ? `adapter-${String(adapter.name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "adapter"}` : "");
    const managedRuntimeUrl = adapter ? getManagedMcpRuntimeUrl(adapter, apiBaseUrl) : "";
    const managedHeadersJson = adapter ? getManagedMcpConnectionHeaders(adapter) : "{}";

    titleNode.textContent = adapter ? "MCP Adapter Settings" : "Create MCP Adapter";
    subtitleNode.textContent = adapter?.name || project.name;
    bodyNode.innerHTML = `
      <div class="mini-card">
        <div class="item-title">Adapter Definition</div>
        <div class="hint" style="margin-top: 4px;">Опиши managed adapter как будущий MCP source: API type, endpoint, auth, read/write policy и способ привязки к проекту.</div>
      </div>
      ${adapter ? `
        <div class="mini-card">
          <div class="item-title">Managed MCP Connection</div>
          <div class="kv-grid" style="margin-top: 8px;">
            <div class="kv-row"><div class="kv-label">Server Name</div><div class="kv-value">${escapeHtml(managedServerName || "not generated yet")}</div></div>
            <div class="kv-row"><div class="kv-label">Adapter ID</div><div class="kv-value">${escapeHtml(adapter.id || "")}</div></div>
            <div class="kv-row"><div class="kv-label">Attached</div><div class="kv-value">${attached ? "yes" : "no"}</div></div>
          </div>
          <div class="panel-grid" style="margin-top: 12px;">
            <div class="form-grid" style="grid-column: 1 / -1;">
              <div class="section-title">Managed MCP URL</div>
              <textarea class="textarea json-textarea" readonly>${escapeHtml(managedRuntimeUrl)}</textarea>
            </div>
            <div class="form-grid">
              <div class="section-title">Connection Headers</div>
              <textarea class="textarea json-textarea" readonly>${escapeHtml(managedHeadersJson)}</textarea>
            </div>
            <div class="form-grid">
              <div class="section-title">Generated Server URL</div>
              <textarea class="textarea json-textarea" readonly>${escapeHtml(generatedServer?.url || managedRuntimeUrl)}</textarea>
            </div>
          </div>
          <div class="hint" style="margin-top: 8px;">Используй этот URL и headers для подключения к созданному managed MCP server. Если adapter не attached к проекту, runtime URL уже доступен, но project generated server ещё не привязан.</div>
        </div>
      ` : ""}
      <div class="panel-grid">
        <div class="form-grid">
          <div class="section-title">Name</div>
          <input id="mcp-adapter-name" class="field" placeholder="docker-swarm-main" value="${escapeHtml(form.name)}" />
        </div>
        <div class="form-grid">
          <div class="section-title">Kind</div>
          <select id="mcp-adapter-kind" class="select">
            <option value="docker-swarm"${form.kind === "docker-swarm" ? " selected" : ""}>docker-swarm</option>
            <option value="portainer"${form.kind === "portainer" ? " selected" : ""}>portainer</option>
            <option value="tavily"${form.kind === "tavily" ? " selected" : ""}>tavily (web search)</option>
            <option value="openapi"${form.kind === "openapi" ? " selected" : ""}>openapi</option>
            <option value="rest-manual"${form.kind === "rest-manual" ? " selected" : ""}>rest-manual</option>
            <option value="graphql"${form.kind === "graphql" ? " selected" : ""}>graphql</option>
          </select>
        </div>
        <div class="form-grid">
          <div class="section-title">Status</div>
          <select id="mcp-adapter-status" class="select">
            <option value="draft"${form.status === "draft" ? " selected" : ""}>draft</option>
            <option value="ready"${form.status === "ready" ? " selected" : ""}>ready</option>
            <option value="paused"${form.status === "paused" ? " selected" : ""}>paused</option>
          </select>
        </div>
        <div class="form-grid">
          <div class="section-title">Auth Type</div>
          <select id="mcp-adapter-auth-type" class="select">
            <option value="none"${form.authType === "none" ? " selected" : ""}>none</option>
            <option value="bearer"${form.authType === "bearer" ? " selected" : ""}>bearer</option>
            <option value="basic"${form.authType === "basic" ? " selected" : ""}>basic</option>
            <option value="api-key"${form.authType === "api-key" ? " selected" : ""}>api-key</option>
          </select>
        </div>
        <div class="form-grid">
          <div class="section-title">Base URL</div>
          <input id="mcp-adapter-base-url" class="field" placeholder="https://swarm.example.com/api" value="${escapeHtml(form.baseUrl)}" />
        </div>
        <div class="form-grid">
          <div class="section-title">Schema URL</div>
          <input id="mcp-adapter-schema-url" class="field" placeholder="https://swarm.example.com/openapi.json" value="${escapeHtml(form.schemaUrl)}" />
        </div>
        <div class="form-grid" style="grid-column: 1 / -1;">
          <label class="check-row"><input id="mcp-adapter-read-only" type="checkbox"${form.readOnly ? " checked" : ""} /> <span>Read-only adapter policy</span></label>
          <label class="check-row"><input id="mcp-adapter-attached" type="checkbox"${attached ? " checked" : ""} /> <span>Attach this adapter to current project</span></label>
        </div>
        <div id="docker-swarm-fields" class="mini-card" style="grid-column: 1 / -1;${form.kind === "docker-swarm" ? "" : " display: none;"}">
          <div class="item-title">Docker Swarm Connection</div>
          <div class="hint" style="margin-top: 4px;">Явная конфигурация manager endpoint и versioned Docker API для swarm preset.</div>
          <div class="panel-grid" style="margin-top: 12px;">
            <div class="form-grid">
              <div class="section-title">Manager Endpoint</div>
              <input id="mcp-adapter-manager-endpoint" class="field" placeholder="https://swarm-manager.example.com" value="${escapeHtml(form.managerEndpoint)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">API Version</div>
              <input id="mcp-adapter-api-version" class="field" placeholder="v1.46" value="${escapeHtml(form.apiVersion)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">TLS Mode</div>
              <select id="mcp-adapter-tls-mode" class="select">
                <option value="https"${form.tlsMode === "https" ? " selected" : ""}>https</option>
                <option value="https_insecure"${form.tlsMode === "https_insecure" ? " selected" : ""}>https_insecure</option>
                <option value="mtls_external"${form.tlsMode === "mtls_external" ? " selected" : ""}>mtls_external</option>
                <option value="http"${form.tlsMode === "http" ? " selected" : ""}>http</option>
              </select>
            </div>
            <div class="form-grid">
              <div class="section-title">TLS Cert Path</div>
              <input id="mcp-adapter-tls-cert-path" class="field" placeholder="/run/secrets/swarm-client.crt" value="${escapeHtml(form.tlsCertPath)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">TLS Key Path</div>
              <input id="mcp-adapter-tls-key-path" class="field" placeholder="/run/secrets/swarm-client.key" value="${escapeHtml(form.tlsKeyPath)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">TLS CA Path</div>
              <input id="mcp-adapter-tls-ca-path" class="field" placeholder="/run/secrets/swarm-ca.pem" value="${escapeHtml(form.tlsCaPath)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">TLS Server Name</div>
              <input id="mcp-adapter-tls-server-name" class="field" placeholder="swarm-manager.internal" value="${escapeHtml(form.tlsServerName)}" />
            </div>
          </div>
          <div class="hint" style="margin-top: 8px;">Runtime сейчас использует manager endpoint, API version и TLS settings. Для mtls_external нужны cert/key paths.</div>
        </div>
        <div id="tavily-fields" class="mini-card" style="grid-column: 1 / -1;${form.kind === "tavily" ? "" : " display: none;"}">
          <div class="item-title">Tavily Web Search</div>
          <div class="hint" style="margin-top: 4px;">Даёт модели инструменты <code>web_search</code> и <code>web_extract</code> через Tavily API. Получи ключ на <a href="https://tavily.com" target="_blank">tavily.com</a> (бесплатный tier: 1000 запросов/мес).</div>
          <div class="panel-grid" style="margin-top: 12px;">
            <div class="form-grid" style="grid-column: 1 / -1;">
              <div class="section-title">Tavily API Key</div>
              <input id="mcp-adapter-tavily-api-key" class="field" placeholder="tvly-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" value="${escapeHtml(form.tavilyApiKey || "")}" />
              <div class="hint" style="margin-top: 4px;">Сохраняется в Headers как <code>Authorization: Bearer tvly-...</code>. Base URL выставится автоматически.</div>
            </div>
          </div>
        </div>
        <div id="portainer-fields" class="mini-card" style="grid-column: 1 / -1;${form.kind === "portainer" ? "" : " display: none;"}">
          <div class="item-title">Portainer Connection</div>
          <div class="hint" style="margin-top: 4px;">Отдельный preset для Portainer API и Docker gateway через выбранный environment.</div>
          <div class="panel-grid" style="margin-top: 12px;">
            <div class="form-grid">
              <div class="section-title">Portainer URL</div>
              <input id="mcp-adapter-portainer-url" class="field" placeholder="https://portainer.example.com:9443" value="${escapeHtml(form.portainerUrl)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">Environment ID</div>
              <input id="mcp-adapter-portainer-environment-id" class="field" placeholder="1" value="${escapeHtml(form.portainerEnvironmentId)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">Gateway API Version</div>
              <input id="mcp-adapter-portainer-gateway-api-version" class="field" placeholder="v1.46" value="${escapeHtml(form.portainerGatewayApiVersion)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">TLS Mode</div>
              <select id="mcp-adapter-portainer-tls-mode" class="select">
                <option value="https"${form.tlsMode === "https" ? " selected" : ""}>https</option>
                <option value="https_insecure"${form.tlsMode === "https_insecure" ? " selected" : ""}>https_insecure</option>
                <option value="mtls_external"${form.tlsMode === "mtls_external" ? " selected" : ""}>mtls_external</option>
                <option value="http"${form.tlsMode === "http" ? " selected" : ""}>http</option>
              </select>
            </div>
            <div class="form-grid">
              <div class="section-title">Auth Mode</div>
              <select id="mcp-adapter-portainer-auth-mode" class="select">
                <option value="x-api-key"${form.portainerAuthMode === "x-api-key" ? " selected" : ""}>X-API-Key</option>
                <option value="bearer"${form.portainerAuthMode === "bearer" ? " selected" : ""}>Bearer JWT</option>
                <option value="headers-only"${form.portainerAuthMode === "headers-only" ? " selected" : ""}>Headers only</option>
              </select>
            </div>
            <div class="form-grid">
              <div class="section-title">Portainer API Key</div>
              <input id="mcp-adapter-portainer-api-key" class="field" placeholder="ptr_xxx or generated access key" value="${escapeHtml(form.portainerApiKey)}" />
            </div>
            <div class="form-grid" style="grid-column: 1 / -1;">
              <div class="section-title">Bearer Token</div>
              <input id="mcp-adapter-portainer-bearer-token" class="field" placeholder="eyJhbGciOi..." value="${escapeHtml(form.portainerBearerToken)}" />
            </div>
            <div class="form-grid" style="grid-column: 1 / -1;">
              <label class="check-row"><input id="mcp-adapter-portainer-use-gateway" type="checkbox"${form.portainerUseGateway ? " checked" : ""} /> <span>Enable Docker gateway tools for selected environment</span></label>
            </div>
            <div class="form-grid">
              <div class="section-title">TLS Cert Path</div>
              <input id="mcp-adapter-portainer-tls-cert-path" class="field" placeholder="/run/secrets/portainer-client.crt" value="${escapeHtml(form.tlsCertPath)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">TLS Key Path</div>
              <input id="mcp-adapter-portainer-tls-key-path" class="field" placeholder="/run/secrets/portainer-client.key" value="${escapeHtml(form.tlsKeyPath)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">TLS CA Path</div>
              <input id="mcp-adapter-portainer-tls-ca-path" class="field" placeholder="/run/secrets/portainer-ca.pem" value="${escapeHtml(form.tlsCaPath)}" />
            </div>
            <div class="form-grid">
              <div class="section-title">TLS Server Name</div>
              <input id="mcp-adapter-portainer-tls-server-name" class="field" placeholder="portainer.internal" value="${escapeHtml(form.tlsServerName)}" />
            </div>
          </div>
          <div class="hint" style="margin-top: 8px;">Для API key укажи заголовок <code>X-API-Key</code> в Headers. Для JWT можно использовать <code>Authorization: Bearer ...</code>.</div>
        </div>
        <div class="form-grid">
          <div class="section-title">Headers (JSON object)</div>
          <textarea id="mcp-adapter-headers" class="textarea json-textarea" placeholder='{"Authorization":"Bearer ..."}'>${escapeHtml(form.headers)}</textarea>
        </div>
        <div class="form-grid">
          <div class="section-title">Notes</div>
          <textarea id="mcp-adapter-notes" class="textarea json-textarea" placeholder="Какие endpoints и policy здесь нужны">${escapeHtml(form.notes)}</textarea>
        </div>
      </div>
    `;
    footNode.innerHTML = `
      <div class="hint">Docker Swarm preset использует явные connection fields поверх общего adapter registry.</div>
      <div class="row">
        <button id="mcp-adapter-back" class="btn secondary">Back</button>
        <button id="mcp-adapter-save" class="btn">${adapter ? "Save Adapter" : "Create Adapter"}</button>
      </div>
    `;
    el("mcp-adapter-back").addEventListener("click", () => openSlidePanel("mcp-adapters"));
    el("mcp-adapter-kind").addEventListener("change", () => {
      const kind = el("mcp-adapter-kind").value;
      const dockerNode = el("docker-swarm-fields");
      const portainerNode = el("portainer-fields");
      const tavilyNode = el("tavily-fields");
      if (dockerNode) {
        dockerNode.style.display = kind === "docker-swarm" ? "" : "none";
      }
      if (portainerNode) {
        portainerNode.style.display = kind === "portainer" ? "" : "none";
      }
      if (tavilyNode) {
        tavilyNode.style.display = kind === "tavily" ? "" : "none";
      }
    });
    el("mcp-adapter-save").addEventListener("click", () => ctx.withUiError(ctx.actions.saveMcpAdapterSettings));
    return true;
  }

  if (state.slidePanel.kind === "mcp-servers") {
    const servers = getProjectMcpServers(project).sort((a, b) => {
      const typeOrder = (s) => s.sourceType === "system" ? 0 : s.sourceType === "adapter" ? 2 : 1;
      const typeDiff = typeOrder(a) - typeOrder(b);
      return typeDiff !== 0 ? typeDiff : String(a.name || "").localeCompare(String(b.name || ""));
    });
    const systemCount = getProjectSystemMcpServers(project).length;
    const manualCount = getProjectManualMcpServers(project).length;
    const generatedCount = getProjectGeneratedMcpServers(project).length;
    titleNode.textContent = "MCP Servers";
    subtitleNode.textContent = project.name;
    bodyNode.innerHTML = `
      <div class="mini-card">
        <div class="item-title">Project MCP Connections</div>
        <div class="hint" style="margin-top: 4px;">Подключай MCP серверы для конкретного проекта, включай их по месту и открывай настройки без ручного редактирования JSON.</div>
      </div>
      <div class="mini-card">
        <div class="kv-grid" style="margin-top: 8px;">
          <div class="kv-row"><div class="kv-label">System</div><div class="kv-value">${systemCount}</div></div>
          <div class="kv-row"><div class="kv-label">Manual</div><div class="kv-value">${manualCount}</div></div>
          <div class="kv-row"><div class="kv-label">Generated</div><div class="kv-value">${generatedCount}</div></div>
        </div>
      </div>
      <div class="mcp-server-list">
        ${servers.length ? servers.map((server) => `
          <div class="mini-card mcp-server-card">
            <div class="mcp-server-head">
              <div>
                <div class="item-title">
                  ${escapeHtml(server.name || "unnamed")}
                  ${server.sourceType === "system" ? `<span class="badge badge-system" style="margin-left: 6px; font-size: 10px; padding: 1px 6px; border-radius: 4px; background: var(--accent, #5b8cf5); color: #fff; vertical-align: middle;">system</span>` : ""}
                </div>
                <div class="mcp-server-meta" style="margin-top: 6px;">${renderMcpServerSummary(server)}</div>
              </div>
              <div class="hint">${escapeHtml(server.command || server.url || "No endpoint configured")}</div>
            </div>
            <div class="mcp-server-actions">
              <button class="btn secondary" data-mcp-settings="${escapeHtml(server.name)}">Settings</button>
              ${server.sourceType === "system"
                ? `<button class="btn secondary" data-mcp-test="${escapeHtml(server.name)}">Test</button>`
                : server.sourceType === "adapter"
                  ? `<button class="btn secondary" data-mcp-open-adapter="${escapeHtml(server.sourceAdapterId || "")}">Open Adapter</button>
                     <button class="btn secondary" data-mcp-detach-adapter="${escapeHtml(server.sourceAdapterId || "")}">Detach</button>`
                  : `<button class="btn secondary" data-mcp-toggle="${escapeHtml(server.name)}">${server.enabled === false ? "Activate" : "Disable"}</button>
                     <button class="btn secondary" data-mcp-test="${escapeHtml(server.name)}">Test</button>
                     <button class="btn secondary" data-mcp-delete="${escapeHtml(server.name)}">Delete</button>`}
            </div>
          </div>
        `).join("") : `
          <div class="mini-card">
            <div class="item-title">No MCP servers yet</div>
            <div class="hint" style="margin-top: 4px;">Добавь первый MCP сервер для этого проекта и настрой transport, command или URL.</div>
          </div>
        `}
      </div>
    `;
    footNode.innerHTML = `
      <div class="hint">Supported transports: stdio, streamable_http, sse.</div>
      <div class="row">
        <button id="mcp-servers-close" class="btn secondary">Close</button>
        <button id="mcp-servers-add" class="btn">Add Server</button>
      </div>
    `;
    el("mcp-servers-close").addEventListener("click", closeSlidePanel);
    el("mcp-servers-add").addEventListener("click", () => openSlidePanel("mcp-server-settings", { create: true }));
    bodyNode.querySelectorAll("[data-mcp-toggle]").forEach((node) => {
      node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.toggleMcpServerEnabled(node.dataset.mcpToggle)));
    });
    bodyNode.querySelectorAll("[data-mcp-settings]").forEach((node) => {
      node.addEventListener("click", () => openSlidePanel("mcp-server-settings", { serverName: node.dataset.mcpSettings }));
    });
    bodyNode.querySelectorAll("[data-mcp-open-adapter]").forEach((node) => {
      node.addEventListener("click", () => openSlidePanel("mcp-adapter-settings", { adapterId: node.dataset.mcpOpenAdapter }));
    });
    bodyNode.querySelectorAll("[data-mcp-detach-adapter]").forEach((node) => {
      node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.toggleMcpAdapterAttached(node.dataset.mcpDetachAdapter)));
    });
    bodyNode.querySelectorAll("[data-mcp-test]").forEach((node) => {
      node.addEventListener("click", () => ctx.withUiError(() => ctx.actions.testMcpServer(node.dataset.mcpTest)));
    });
    bodyNode.querySelectorAll("[data-mcp-delete]").forEach((node) => {
      node.addEventListener("click", () => openConfirmModal({
        title: "Delete MCP Server",
        subtitle: node.dataset.mcpDelete,
        message: `Delete MCP server "${node.dataset.mcpDelete}" from project settings?`,
        confirmLabel: "Delete",
        onSubmit: () => ctx.actions.deleteMcpServer(node.dataset.mcpDelete),
      }));
    });
    return true;
  }

  if (state.slidePanel.kind === "mcp-server-settings") {
    const payload = state.slidePanel.payload || {};
    const servers = getProjectMcpServers(project);
    const server = payload.create
      ? null
      : servers.find((item) => item.name === payload.serverName) || null;
    const form = getMcpServerForm(server);
    const catalog = payload.catalog || null;
    const isGeneratedServer = server?.sourceType === "adapter";
    const isSystemServer = server?.sourceType === "system";
    const tools = Array.isArray(catalog?.tools) ? catalog.tools : [];
    const resources = Array.isArray(catalog?.resources) ? catalog.resources : [];
    const prompts = Array.isArray(catalog?.prompts) ? catalog.prompts : [];

    titleNode.textContent = server ? "MCP Server Settings" : "Add MCP Server";
    subtitleNode.textContent = server?.name || project.name;
    bodyNode.innerHTML = `
      <div class="mini-card">
        <div class="item-title">Connection Setup</div>
        <div class="hint" style="margin-top: 4px;">Для <code>stdio</code> укажи command и args. Для <code>streamable_http</code> и <code>sse</code> укажи URL и, при необходимости, headers.</div>
      </div>
      ${isSystemServer ? `
        <div class="mini-card">
          <div class="item-title">System Server</div>
          <div class="kv-grid" style="margin-top: 8px;">
            <div class="kv-row"><div class="kv-label">Source</div><div class="kv-value">platform built-in</div></div>
            <div class="kv-row"><div class="kv-label">Transport</div><div class="kv-value">${escapeHtml(form.transport)}</div></div>
            <div class="kv-row"><div class="kv-label">URL</div><div class="kv-value">${escapeHtml(form.url)}</div></div>
            <div class="kv-row"><div class="kv-label">Write tools</div><div class="kv-value">${form.allowWriteTools ? "yes" : "no"}</div></div>
          </div>
          <div class="hint" style="margin-top: 8px;">Этот MCP сервер встроен в платформу и доступен во всех проектах автоматически. Конфигурировать его не нужно.</div>
        </div>
      ` : isGeneratedServer ? `
        <div class="mini-card">
          <div class="item-title">Generated From Adapter</div>
          <div class="kv-grid" style="margin-top: 8px;">
            <div class="kv-row"><div class="kv-label">Source</div><div class="kv-value">${escapeHtml(form.sourceAdapterName || "adapter")}</div></div>
            <div class="kv-row"><div class="kv-label">Config</div><div class="kv-value">managed by adapter</div></div>
          </div>
          <div class="hint" style="margin-top: 8px;">Этот project MCP server создаётся автоматически из attached adapter. Менять transport, URL и policy нужно в настройках адаптера или в managed runtime layer.</div>
        </div>
      ` : ""}
      <div class="panel-grid">
        <div class="form-grid">
          <div class="section-title">Name</div>
          <input id="mcp-server-name" class="field" placeholder="filesystem" value="${escapeHtml(form.name)}" />
        </div>
        <div class="form-grid">
          <div class="section-title">Transport</div>
          <select id="mcp-server-transport" class="select">
            <option value="stdio"${form.transport === "stdio" ? " selected" : ""}>stdio</option>
            <option value="streamable_http"${form.transport === "streamable_http" ? " selected" : ""}>streamable_http</option>
            <option value="sse"${form.transport === "sse" ? " selected" : ""}>sse</option>
          </select>
        </div>
        <div class="form-grid">
          <div class="section-title">Command</div>
          <input id="mcp-server-command" class="field" placeholder="./node_modules/.bin/mcp-server-filesystem" value="${escapeHtml(form.command)}" />
        </div>
        <div class="form-grid">
          <div class="section-title">URL</div>
          <input id="mcp-server-url" class="field" placeholder="http://localhost:3001/mcp" value="${escapeHtml(form.url)}" />
        </div>
        <div class="form-grid">
          <div class="section-title">Working Directory</div>
          <input id="mcp-server-cwd" class="field" placeholder="/workspace/project" value="${escapeHtml(form.cwd)}" />
        </div>
        <div class="form-grid">
          <div class="section-title">Timeout (ms)</div>
          <input id="mcp-server-timeout" class="field" type="number" min="1" placeholder="30000" value="${escapeHtml(form.timeoutMs)}" />
        </div>
        <div class="form-grid" style="grid-column: 1 / -1;">
          <label class="check-row"><input id="mcp-server-enabled" type="checkbox"${form.enabled ? " checked" : ""} /> <span>Server is active for this project</span></label>
          <label class="check-row"><input id="mcp-server-allow-write" type="checkbox"${form.allowWriteTools ? " checked" : ""} /> <span>Allow write-capable MCP tools</span></label>
        </div>
        <div class="form-grid">
          <div class="section-title">Args (JSON array)</div>
          <textarea id="mcp-server-args" class="textarea json-textarea" placeholder='["/workspace/project"]'>${escapeHtml(form.args)}</textarea>
        </div>
        <div class="form-grid">
          <div class="section-title">Headers (JSON object)</div>
          <textarea id="mcp-server-headers" class="textarea json-textarea" placeholder='{"Authorization":"Bearer ..."}'>${escapeHtml(form.headers)}</textarea>
        </div>
        <div class="form-grid" style="grid-column: 1 / -1;">
          <div class="section-title">Env (JSON object)</div>
          <textarea id="mcp-server-env" class="textarea json-textarea" placeholder='{"NODE_ENV":"production"}'>${escapeHtml(form.env)}</textarea>
        </div>
      </div>
      ${server ? `
        <div class="mini-card">
          <div class="item-title">Capabilities</div>
          <div class="kv-grid" style="margin-top: 8px;">
            <div class="kv-row"><div class="kv-label">Tools</div><div class="kv-value">${catalog ? tools.length : "not loaded"}</div></div>
            <div class="kv-row"><div class="kv-label">Resources</div><div class="kv-value">${catalog ? resources.length : "not loaded"}</div></div>
            <div class="kv-row"><div class="kv-label">Prompts</div><div class="kv-value">${catalog ? prompts.length : "not loaded"}</div></div>
          </div>
          <div class="row" style="margin-top: 8px;">
            <button id="mcp-server-load-catalog" class="btn secondary">${catalog ? "Refresh Capabilities" : "Load Capabilities"}</button>
          </div>
          ${catalog ? `
            <div class="hint" style="margin-top: 8px;">Server version: ${escapeHtml(catalog.connection?.serverVersion?.name || "unknown")} ${escapeHtml(catalog.connection?.serverVersion?.version || "")}</div>
            <div class="mcp-capability-list" style="margin-top: 10px;">
              ${tools.length ? tools.map((tool) => `
                <div class="panel-card mcp-capability-card">
                  <div class="mcp-capability-head">
                    <div>
                      <div class="item-title">${escapeHtml(tool.title || tool.name || "Tool")}</div>
                      <div class="mcp-server-meta" style="margin-top: 6px;">${renderMcpToolSummary(tool)}</div>
                    </div>
                  </div>
                  <div class="hint">${escapeHtml(tool.description || "No description")}</div>
                </div>
              `).join("") : `
                <div class="panel-card">
                  <div class="item-title">No tools</div>
                  <div class="hint" style="margin-top: 4px;">Этот MCP сервер не вернул tools catalog.</div>
                </div>
              `}
              ${(resources.length || prompts.length) ? `
                <div class="panel-card">
                  <div class="item-title">Other Capabilities</div>
                  <div class="hint" style="margin-top: 4px;">Resources: ${resources.length}. Prompts: ${prompts.length}.</div>
                </div>
              ` : ""}
            </div>
          ` : `
            <div class="hint" style="margin-top: 8px;">Нажми Load Capabilities, чтобы увидеть, какие tools, resources и prompts реально отдает этот MCP сервер.</div>
          `}
        </div>
      ` : ""}
    `;
    footNode.innerHTML = `
      <div class="hint">${
        isSystemServer
          ? "System server встроен в платформу и не редактируется."
          : isGeneratedServer
            ? "Generated server управляется через attached adapter и не редактируется как manual entry."
            : "Настройки сохраняются в project memory preferences и сразу используются worker-ом для следующих run."
      }</div>
      <div class="row">
        <button id="mcp-server-back" class="btn secondary">Back</button>
        ${isSystemServer
          ? ""
          : isGeneratedServer
            ? `<button id="mcp-server-save-generated" class="btn">Save Adapter</button>
               <button id="mcp-server-open-adapter" class="btn secondary">Open Adapter</button>`
            : `<button id="mcp-server-save" class="btn">${server ? "Save Changes" : "Add Server"}</button>`}
      </div>
    `;
    el("mcp-server-back").addEventListener("click", () => openSlidePanel("mcp-servers"));
    if (el("mcp-server-save")) {
      el("mcp-server-save").addEventListener("click", () => ctx.withUiError(ctx.actions.saveMcpServerSettings));
    }
    if (el("mcp-server-save-generated")) {
      el("mcp-server-save-generated").addEventListener("click", () => ctx.withUiError(() => ctx.actions.saveGeneratedMcpServerSettings(server?.name)));
    }
    if (el("mcp-server-open-adapter")) {
      el("mcp-server-open-adapter").addEventListener("click", () => openSlidePanel("mcp-adapter-settings", { adapterId: form.sourceAdapterId }));
    }
    if (server && el("mcp-server-load-catalog")) {
      el("mcp-server-load-catalog").addEventListener("click", () => ctx.withUiError(() => ctx.actions.loadMcpServerCatalog(server.name)));
    }
    return true;
  }

  return false;
}
