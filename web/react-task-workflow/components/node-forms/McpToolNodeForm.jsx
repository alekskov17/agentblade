import React, { useEffect, useMemo, useState } from "react";

function buildDefaultArgumentsFromSchema(schema) {
  const properties = schema?.type === "object" && schema?.properties && typeof schema.properties === "object"
    ? schema.properties
    : null;
  if (!properties) {
    return {};
  }

  const defaults = {};
  Object.entries(properties).forEach(([fieldKey, propertySchema]) => {
    if (propertySchema?.default !== undefined) {
      defaults[fieldKey] = propertySchema.default;
      return;
    }
    if (propertySchema?.type === "object") {
      defaults[fieldKey] = {};
      return;
    }
    if (propertySchema?.type === "array") {
      defaults[fieldKey] = [];
    }
  });
  return defaults;
}

export function McpToolNodeForm({
  config,
  mcpServers,
  mcpTools,
  hasNodeFieldIssue,
  hasMcpArgumentIssue,
  nodeArgumentsDraft,
  nodeArgumentsError,
  patchNodeConfig,
  handleNodeJsonField,
  setNodeArgumentsDraft,
  setNodeArgumentsError,
}) {
  const hasServerOptions = Array.isArray(mcpServers) && mcpServers.length > 0;
  const hasToolOptions = Array.isArray(mcpTools) && mcpTools.length > 0;
  const selectedTool = hasToolOptions ? mcpTools.find((tool) => tool.name === config.toolName) || null : null;
  const readOnlyHint = selectedTool?.annotations?.readOnlyHint !== false;
  const destructiveHint = Boolean(selectedTool?.annotations?.destructiveHint);
  const inputSchema = selectedTool?.inputSchema && typeof selectedTool.inputSchema === "object" ? selectedTool.inputSchema : null;
  const schemaProperties = inputSchema?.type === "object" && inputSchema?.properties && typeof inputSchema.properties === "object"
    ? inputSchema.properties
    : null;
  const requiredFields = useMemo(
    () => new Set(Array.isArray(inputSchema?.required) ? inputSchema.required : []),
    [inputSchema?.required]
  );
  const [jsonFieldDrafts, setJsonFieldDrafts] = useState({});
  const [jsonFieldErrors, setJsonFieldErrors] = useState({});
  const argumentsValue = config.arguments && typeof config.arguments === "object" && !Array.isArray(config.arguments)
    ? config.arguments
    : {};

  useEffect(() => {
    const nextDrafts = {};
    Object.entries(schemaProperties || {}).forEach(([fieldKey, propertySchema]) => {
      if (propertySchema?.type === "object" || propertySchema?.type === "array") {
        nextDrafts[fieldKey] = JSON.stringify(argumentsValue[fieldKey] ?? (propertySchema.type === "array" ? [] : {}), null, 2);
      }
    });
    setJsonFieldDrafts(nextDrafts);
    setJsonFieldErrors({});
  }, [config.toolName, config.serverName, schemaProperties, config.arguments]);

  const updateArguments = (patch) => {
    const nextArguments = {
      ...argumentsValue,
      ...patch,
    };

    Object.keys(nextArguments).forEach((key) => {
      const value = nextArguments[key];
      if (value === undefined || value === "") {
        delete nextArguments[key];
      }
    });

    patchNodeConfig({ arguments: nextArguments });
    setNodeArgumentsDraft(JSON.stringify(nextArguments, null, 2));
    setNodeArgumentsError("");
  };

  const updateScalarField = (fieldKey, propertySchema, rawValue) => {
    if (propertySchema?.type === "number" || propertySchema?.type === "integer") {
      updateArguments({ [fieldKey]: rawValue === "" ? undefined : Number(rawValue) });
      return;
    }

    if (propertySchema?.type === "boolean") {
      updateArguments({ [fieldKey]: Boolean(rawValue) });
      return;
    }

    updateArguments({ [fieldKey]: rawValue });
  };

  const updateJsonField = (fieldKey, rawValue) => {
    setJsonFieldDrafts((current) => ({
      ...current,
      [fieldKey]: rawValue,
    }));

    const trimmed = String(rawValue || "").trim();
    if (!trimmed) {
      setJsonFieldErrors((current) => ({ ...current, [fieldKey]: "" }));
      updateArguments({ [fieldKey]: undefined });
      return;
    }

    try {
      const parsed = JSON.parse(trimmed);
      setJsonFieldErrors((current) => ({ ...current, [fieldKey]: "" }));
      updateArguments({ [fieldKey]: parsed });
    } catch (error) {
      setJsonFieldErrors((current) => ({
        ...current,
        [fieldKey]: error.message || "Invalid JSON.",
      }));
    }
  };

  const renderSchemaField = (fieldKey, propertySchema = {}) => {
    const label = propertySchema.title || fieldKey;
    const description = propertySchema.description || "";
    const isRequired = requiredFields.has(fieldKey);
    const value = argumentsValue[fieldKey];
    const placeholder = propertySchema.examples?.[0] !== undefined
      ? String(propertySchema.examples[0])
      : propertySchema.default !== undefined
        ? String(propertySchema.default)
        : "";
    const fieldHint = [
      description,
      propertySchema.default !== undefined ? `Default: ${JSON.stringify(propertySchema.default)}` : "",
      propertySchema.examples?.[0] !== undefined ? `Example: ${JSON.stringify(propertySchema.examples[0])}` : "",
    ].filter(Boolean).join(" ");

    if (Array.isArray(propertySchema.enum)) {
      return (
        <label key={fieldKey} className={`workflow-builder-field${hasMcpArgumentIssue?.(fieldKey) ? " workflow-builder-field-invalid" : ""}`}>
          <span>{label}{isRequired ? " *" : ""}</span>
          <select
            value={value ?? ""}
            onChange={(event) => updateScalarField(fieldKey, propertySchema, event.target.value)}
          >
            <option value="">select value</option>
            {propertySchema.enum.map((option) => (
              <option key={String(option)} value={String(option)}>{String(option)}</option>
            ))}
          </select>
          {fieldHint ? <div className="workflow-builder-inline-hint">{fieldHint}</div> : null}
        </label>
      );
    }

    if (propertySchema.type === "boolean") {
      return (
        <label key={fieldKey} className={`workflow-builder-field${hasMcpArgumentIssue?.(fieldKey) ? " workflow-builder-field-invalid" : ""}`}>
          <span>{label}{isRequired ? " *" : ""}</span>
          <select
            value={value === undefined ? "" : value ? "true" : "false"}
            onChange={(event) => updateScalarField(fieldKey, propertySchema, event.target.value === "true")}
          >
            <option value="">select value</option>
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
          {fieldHint ? <div className="workflow-builder-inline-hint">{fieldHint}</div> : null}
        </label>
      );
    }

    if (propertySchema.type === "number" || propertySchema.type === "integer") {
      return (
        <label key={fieldKey} className={`workflow-builder-field${hasMcpArgumentIssue?.(fieldKey) ? " workflow-builder-field-invalid" : ""}`}>
          <span>{label}{isRequired ? " *" : ""}</span>
          <input
            type="number"
            value={value ?? ""}
            placeholder={placeholder}
            onChange={(event) => updateScalarField(fieldKey, propertySchema, event.target.value)}
          />
          {fieldHint ? <div className="workflow-builder-inline-hint">{fieldHint}</div> : null}
        </label>
      );
    }

    if (propertySchema.type === "object" || propertySchema.type === "array") {
      return (
        <label key={fieldKey} className={`workflow-builder-field workflow-builder-field-full${hasMcpArgumentIssue?.(fieldKey) || jsonFieldErrors[fieldKey] ? " workflow-builder-field-invalid" : ""}`}>
          <span>{label}{isRequired ? " *" : ""}</span>
          <textarea
            value={jsonFieldDrafts[fieldKey] ?? ""}
            placeholder={placeholder}
            onChange={(event) => updateJsonField(fieldKey, event.target.value)}
          />
          {fieldHint ? <div className="workflow-builder-inline-hint">{fieldHint}</div> : null}
          {jsonFieldErrors[fieldKey] ? <div className="workflow-builder-error">{jsonFieldErrors[fieldKey]}</div> : null}
        </label>
      );
    }

    return (
      <label key={fieldKey} className={`workflow-builder-field${hasMcpArgumentIssue?.(fieldKey) ? " workflow-builder-field-invalid" : ""}`}>
        <span>{label}{isRequired ? " *" : ""}</span>
        <input
          value={value ?? ""}
          placeholder={placeholder}
          onChange={(event) => updateScalarField(fieldKey, propertySchema, event.target.value)}
        />
        {fieldHint ? <div className="workflow-builder-inline-hint">{fieldHint}</div> : null}
      </label>
    );
  };

  return (
    <>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("serverName") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Server Name</span>
        {hasServerOptions ? (
          <select
            value={config.serverName || ""}
            onChange={(event) => patchNodeConfig({ serverName: event.target.value, toolName: "" })}
          >
            <option value="">select server</option>
            {mcpServers.map((server) => (
              <option key={server.name} value={server.name}>{server.name}</option>
            ))}
          </select>
        ) : (
          <input
            value={config.serverName || ""}
            onChange={(event) => patchNodeConfig({ serverName: event.target.value })}
          />
        )}
      </label>
      <label className={`workflow-builder-field${hasNodeFieldIssue?.("toolName") ? " workflow-builder-field-invalid" : ""}`}>
        <span>Tool Name</span>
        {hasToolOptions ? (
          <select
            value={config.toolName || ""}
            onChange={(event) => {
              const nextToolName = event.target.value;
              const nextTool = mcpTools.find((tool) => tool.name === nextToolName) || null;
              const nextSchema = nextTool?.inputSchema && typeof nextTool.inputSchema === "object" ? nextTool.inputSchema : null;
              patchNodeConfig({
                toolName: nextToolName,
                arguments: buildDefaultArgumentsFromSchema(nextSchema),
              });
            }}
          >
            <option value="">select tool</option>
            {mcpTools.map((tool) => (
              <option key={tool.name} value={tool.name}>{tool.name}</option>
            ))}
          </select>
        ) : (
          <input
            value={config.toolName || ""}
            onChange={(event) => patchNodeConfig({ toolName: event.target.value })}
          />
        )}
      </label>
      <label className="workflow-builder-field">
        <span>Store As</span>
        <input
          value={config.storeAs || ""}
          onChange={(event) => patchNodeConfig({ storeAs: event.target.value })}
        />
      </label>
      {hasToolOptions ? (
        <div className="workflow-builder-field workflow-builder-field-full">
          <div className="workflow-builder-tool-summary">
            <div className="workflow-builder-inline-hint">
              {selectedTool?.description || "Selected tool description will appear here."}
            </div>
            {selectedTool ? (
              <div className="workflow-builder-tool-badges">
                <span className={`workflow-builder-tool-badge ${readOnlyHint ? "workflow-builder-tool-badge-read" : "workflow-builder-tool-badge-write"}`}>
                  {readOnlyHint ? "read-only" : "write-enabled"}
                </span>
                {destructiveHint ? (
                  <span className="workflow-builder-tool-badge workflow-builder-tool-badge-danger">destructive</span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {schemaProperties ? (
        <div className="workflow-builder-field workflow-builder-field-full">
          <div className="workflow-builder-inline-hint">
            Tool arguments form is generated from MCP input schema.
          </div>
        </div>
      ) : null}
      {schemaProperties ? Object.entries(schemaProperties).map(([fieldKey, propertySchema]) => (
        renderSchemaField(fieldKey, propertySchema)
      )) : null}
      <details className="workflow-builder-advanced-block">
        <summary>Arguments JSON Fallback</summary>
        <div className="workflow-builder-fields" style={{ marginTop: "10px" }}>
          <label className={`workflow-builder-field workflow-builder-field-full${nodeArgumentsError ? " workflow-builder-field-invalid" : ""}`}>
            <span>Arguments JSON</span>
            <textarea
              value={nodeArgumentsDraft}
              onChange={(event) => handleNodeJsonField({
                value: event.target.value,
                setter: setNodeArgumentsDraft,
                errorSetter: setNodeArgumentsError,
                configKey: "arguments",
                emptyValue: {},
                objectOnly: true,
              })}
            />
          </label>
          {nodeArgumentsError ? <div className="workflow-builder-error">{nodeArgumentsError}</div> : null}
        </div>
      </details>
    </>
  );
}
