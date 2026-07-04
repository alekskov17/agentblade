import React, { useEffect, useState } from "react";

function stringifyJson(value, fallback) {
  return JSON.stringify(value ?? fallback, null, 2);
}

function parseObjectJson(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return { value: {}, error: "" };
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { value: {}, error: "Ожидается JSON объект {}" };
    }
    return { value: parsed, error: "" };
  } catch (error) {
    return { value: {}, error: error.message || "Невалидный JSON" };
  }
}

function serverNamesFrom(mcpServers) {
  return (Array.isArray(mcpServers) ? mcpServers : [])
    .map((server) => String(server.name || server.serverName || "").trim())
    .filter(Boolean);
}

export function PortainerTemplateNodeForm({ selectedNode, config, mcpServers, patchNodeConfig, hasNodeFieldIssue }) {
  const type = selectedNode?.type || "";
  const serverNames = serverNamesFrom(mcpServers);
  const [variablesText, setVariablesText] = useState(() => stringifyJson(config.variablesJson || config.variables, {}));
  const [variablesError, setVariablesError] = useState("");

  useEffect(() => {
    setVariablesText(stringifyJson(config.variablesJson || config.variables, {}));
    setVariablesError("");
  }, [selectedNode?.key]);

  const patchVariables = (text) => {
    setVariablesText(text);
    const parsed = parseObjectJson(text);
    setVariablesError(parsed.error);
    if (!parsed.error) {
      patchNodeConfig({ variablesJson: parsed.value });
    }
  };

  const patchNetworks = (value) => {
    patchNodeConfig({
      requiredNetworks: String(value || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    });
  };

  if (type === "portainer_deploy_template") {
    return (
      <>
        <div className="workflow-builder-field workflow-builder-field-full">
          <div className="workflow-builder-inline-hint">
            Узел не принимает templateId/stackId от модели. Он читает результат preflight из workflow state и сам решает create/update.
          </div>
        </div>
        <label className="workflow-builder-field">
          <span>Read Preflight From</span>
          <input
            value={config.storeFrom || "portainerDeployState"}
            onChange={(event) => patchNodeConfig({ storeFrom: event.target.value || undefined })}
          />
        </label>
        <label className="workflow-builder-field">
          <span>Store Result As</span>
          <input
            value={config.storeAs || "portainerDeployResult"}
            onChange={(event) => patchNodeConfig({ storeAs: event.target.value || undefined })}
          />
        </label>
      </>
    );
  }

  if (type === "portainer_deploy_verify") {
    return (
      <>
        <label className="workflow-builder-field">
          <span>Preflight State Key</span>
          <input
            value={config.preflightStore || "portainerDeployState"}
            onChange={(event) => patchNodeConfig({ preflightStore: event.target.value || undefined })}
          />
        </label>
        <label className="workflow-builder-field">
          <span>Deploy State Key</span>
          <input
            value={config.deployStore || "portainerDeployResult"}
            onChange={(event) => patchNodeConfig({ deployStore: event.target.value || undefined })}
          />
        </label>
        <label className="workflow-builder-field">
          <span>Store Result As</span>
          <input
            value={config.storeAs || "portainerDeployVerification"}
            onChange={(event) => patchNodeConfig({ storeAs: event.target.value || undefined })}
          />
        </label>
        <label className="workflow-builder-field">
          <span>Stack Name Override</span>
          <input
            placeholder="bitrix-site"
            value={config.stackName || ""}
            onChange={(event) => patchNodeConfig({ stackName: event.target.value || undefined })}
          />
        </label>
      </>
    );
  }

  return (
    <>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("serverName") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Portainer MCP Server</span>
        {serverNames.length > 0 ? (
          <select
            value={config.serverName || "adapter-portainer-local"}
            onChange={(event) => patchNodeConfig({ serverName: event.target.value || undefined })}
          >
            <option value="">adapter-portainer-local</option>
            {serverNames.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        ) : (
          <input
            placeholder="adapter-portainer-local"
            value={config.serverName || ""}
            onChange={(event) => patchNodeConfig({ serverName: event.target.value || undefined })}
          />
        )}
      </label>
      <label className="workflow-builder-field">
        <span>Environment ID</span>
        <input
          placeholder="1"
          value={config.environmentId || ""}
          onChange={(event) => patchNodeConfig({ environmentId: event.target.value || undefined })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("templateSearch") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Template Search</span>
        <input
          placeholder="bitrix"
          value={config.templateSearch || ""}
          onChange={(event) => patchNodeConfig({ templateSearch: event.target.value || undefined })}
        />
      </label>
      <label className="workflow-builder-field">
        <span>Template ID Override</span>
        <input
          type="number"
          placeholder="custom template id"
          value={config.templateId || ""}
          onChange={(event) => patchNodeConfig({ templateId: event.target.value ? Number(event.target.value) : undefined })}
        />
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("stackName") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Stack Name</span>
        <input
          placeholder="bitrix-site"
          value={config.stackName || ""}
          onChange={(event) => patchNodeConfig({ stackName: event.target.value || undefined })}
        />
      </label>
      <label className="workflow-builder-field">
        <span>Mode</span>
        <select
          value={config.mode || "auto"}
          onChange={(event) => patchNodeConfig({ mode: event.target.value || undefined })}
        >
          <option value="auto">auto</option>
          <option value="swarm">swarm</option>
          <option value="standalone">standalone</option>
        </select>
      </label>
      <label className="workflow-builder-field workflow-builder-field-full">
        <span>Required External Networks</span>
        <input
          placeholder="traefik-public"
          value={(Array.isArray(config.requiredNetworks) ? config.requiredNetworks : []).join(", ")}
          onChange={(event) => patchNetworks(event.target.value)}
        />
        <div className="workflow-builder-inline-hint">
          Если пусто, preflight попробует извлечь external networks из compose файла шаблона.
        </div>
      </label>
      <label className={`workflow-builder-field workflow-builder-field-full${variablesError ? " workflow-builder-field-invalid" : ""}`}>
        <span>Variables JSON</span>
        <textarea
          rows={5}
          placeholder={'{\n  "DOMAIN": "example.com"\n}'}
          value={variablesText}
          onChange={(event) => patchVariables(event.target.value)}
        />
      </label>
      {variablesError ? <div className="workflow-builder-error">{variablesError}</div> : null}
      <label className="workflow-builder-field">
        <span>Store Result As</span>
        <input
          value={config.storeAs || "portainerDeployState"}
          onChange={(event) => patchNodeConfig({ storeAs: event.target.value || undefined })}
        />
      </label>
    </>
  );
}
