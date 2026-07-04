function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asString(value) {
  return String(value ?? "").trim();
}

function asPositiveInt(value, fallback = null) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
}

function getToolPayload(toolResult) {
  const result = toolResult?.result || toolResult;
  if (result?.structuredContent !== undefined) {
    return result.structuredContent;
  }

  const text = Array.isArray(result?.content)
    ? result.content.find((item) => item?.type === "text")?.text
    : "";
  if (typeof text === "string" && text.trim()) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  return result || {};
}

function isToolError(toolResult) {
  const result = toolResult?.result || toolResult;
  const payload = getToolPayload(toolResult);
  return result?.isError === true
    || payload?.ok === false
    || (Number(payload?.status) >= 400);
}

function summarizeError(toolResult) {
  const payload = getToolPayload(toolResult);
  if (payload?.body?.message) return String(payload.body.message);
  if (payload?.message) return String(payload.message);
  if (payload?.details) return String(payload.details);
  if (toolResult?.resultSummary) return String(toolResult.resultSummary);
  return "MCP tool returned an error";
}

function listItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.body)) return payload.body;
  if (Array.isArray(payload?.body?.items)) return payload.body.items;
  return [];
}

function normalizeVariables(value) {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, entryValue]) => [asString(key), asString(entryValue)])
      .filter(([key]) => key),
  );
}

function extractExternalNetworks(composeText) {
  const lines = String(composeText || "").split(/\r?\n/);
  const networks = [];
  let inNetworks = false;
  let current = null;
  let currentIndent = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\t/g, "  ");
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const indent = line.match(/^\s*/)?.[0]?.length || 0;
    if (/^networks:\s*(#.*)?$/.test(trimmed)) {
      inNetworks = true;
      current = null;
      continue;
    }

    if (!inNetworks) continue;
    if (indent === 0 && !/^networks:\s*(#.*)?$/.test(trimmed)) {
      break;
    }

    const networkMatch = trimmed.match(/^([A-Za-z0-9_.-]+):\s*(#.*)?$/);
    if (networkMatch && indent > 0) {
      if (current?.external) {
        networks.push(current.name || current.key);
      }
      current = { key: networkMatch[1], name: networkMatch[1], external: false };
      currentIndent = indent;
      continue;
    }

    if (!current || indent <= currentIndent) continue;
    const externalMatch = trimmed.match(/^external:\s*(true|false)\s*(#.*)?$/i);
    if (externalMatch) {
      current.external = externalMatch[1].toLowerCase() === "true";
    }
    const nameMatch = trimmed.match(/^name:\s*["']?([^"']+)["']?\s*(#.*)?$/);
    if (nameMatch) {
      current.name = nameMatch[1].trim();
    }
  }

  if (current?.external) {
    networks.push(current.name || current.key);
  }

  return [...new Set(networks.filter(Boolean))];
}

function findTemplate(templates, config) {
  const explicitId = asPositiveInt(config.templateId);
  if (explicitId) {
    return templates.find((item) => Number(item.id) === explicitId || Number(item.Id) === explicitId) || null;
  }

  const search = asString(config.templateSearch || config.templateTitle).toLowerCase();
  if (!search) return null;

  return templates.find((item) => asString(item.title || item.Title).toLowerCase() === search)
    || templates.find((item) => asString(item.title || item.Title).toLowerCase().includes(search))
    || null;
}

function findStack(stacks, stackName) {
  const needle = asString(stackName);
  if (!needle) return null;
  return stacks.find((item) => asString(item.Name || item.name).toLowerCase() === needle.toLowerCase()) || null;
}

function getSwarmInfo(payload) {
  const body = isRecord(payload?.body) ? payload.body : payload;
  const swarm = isRecord(body?.Swarm) ? body.Swarm : {};
  const cluster = isRecord(swarm.Cluster) ? swarm.Cluster : {};
  const localNodeState = asString(swarm.LocalNodeState).toLowerCase();
  const controlAvailable = swarm.ControlAvailable === true;
  const swarmId = asString(cluster.ID);
  return {
    active: localNodeState === "active" && controlAvailable,
    localNodeState,
    controlAvailable,
    swarmId,
  };
}

function normalizeNetworks(payload) {
  return listItems(payload).map((item) => ({
    id: asString(item.Id || item.ID || item.id),
    name: asString(item.Name || item.name),
    driver: asString(item.Driver || item.driver),
    scope: asString(item.Scope || item.scope),
    attachable: item.Attachable === true || item.attachable === true,
  })).filter((item) => item.name);
}

function buildNetworkIssues(requiredNetworks, networks, mode) {
  const issues = [];
  const details = requiredNetworks.map((name) => {
    const network = networks.find((item) => item.name === name) || null;
    const ok = Boolean(network)
      && (mode !== "swarm" || (network.driver === "overlay" && network.scope === "swarm"));
    if (!network) {
      issues.push(`Required external network "${name}" was not found in the target Portainer environment.`);
    } else if (mode === "swarm" && (network.driver !== "overlay" || network.scope !== "swarm")) {
      issues.push(`Network "${name}" exists but is ${network.driver}/${network.scope}, expected overlay/swarm.`);
    }
    return { name, ok, network };
  });

  return { issues, details };
}

async function call(runtime, serverName, toolName, args) {
  const result = await runtime.executeMcpToolNode({ key: toolName, type: "mcp_tool" }, {
    config: { serverName, toolName, arguments: args || {} },
    stateJson: runtime.state.stateJson,
  });
  return {
    result,
    payload: getToolPayload(result),
    isError: isToolError(result),
    errorText: isToolError(result) ? summarizeError(result) : "",
  };
}

async function executePortainerTemplatePreflight(runtime, node, params = {}) {
  const config = isRecord(params.config) ? params.config : {};
  const serverName = asString(config.serverName || "adapter-portainer-local");
  const environmentId = asString(config.environmentId || "1");
  const templateSearch = asString(config.templateSearch || config.templateTitle || params.inputJson?.templateSearch || params.inputJson?.taskTitle);
  const stackName = asString(config.stackName || params.inputJson?.stackName || templateSearch.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, ""));
  const configuredRequiredNetworks = Array.isArray(config.requiredNetworks)
    ? config.requiredNetworks.map(asString).filter(Boolean)
    : [];
  const variablesJson = normalizeVariables(config.variablesJson || config.variables);
  const issues = [];
  const calls = {};

  if (!serverName) issues.push("Portainer MCP serverName is required.");
  if (!templateSearch && !asPositiveInt(config.templateId)) issues.push("templateSearch or templateId is required.");
  if (!stackName) issues.push("stackName is required.");

  const templatesCall = await call(runtime, serverName, "list_portainer_templates", {
    source: config.templateSource || "custom",
    ...(templateSearch ? { search: templateSearch } : {}),
  });
  calls.templates = { ok: !templatesCall.isError, count: listItems(templatesCall.payload).length, errorText: templatesCall.errorText };
  if (templatesCall.isError) issues.push(`Template discovery failed: ${templatesCall.errorText}`);

  const templates = listItems(templatesCall.payload);
  const template = findTemplate(templates, config);
  if (!template) {
    issues.push(`No matching Portainer template found for "${templateSearch || config.templateId}".`);
  }

  let inspectCall = null;
  let composeText = "";
  if (template) {
    inspectCall = await call(runtime, serverName, "inspect_portainer_template", {
      templateId: Number(template.id || template.Id),
      source: asString(template.source || config.templateSource || "custom") || "custom",
      includeFile: true,
    });
    calls.templateInspect = { ok: !inspectCall.isError, errorText: inspectCall.errorText };
    if (inspectCall.isError) {
      issues.push(`Template inspect failed: ${inspectCall.errorText}`);
    } else {
      composeText = asString(inspectCall.payload?.template?.fileContent);
    }
  }

  const stacksCall = await call(runtime, serverName, "list_portainer_stacks", { environmentId });
  calls.stacks = { ok: !stacksCall.isError, count: listItems(stacksCall.payload).length, errorText: stacksCall.errorText };
  if (stacksCall.isError) issues.push(`Stack discovery failed: ${stacksCall.errorText}`);
  const existingStack = findStack(listItems(stacksCall.payload), stackName);

  const swarmCall = await call(runtime, serverName, "portainer_swarm_info", { environmentId });
  calls.swarmInfo = { ok: !swarmCall.isError, errorText: swarmCall.errorText };
  if (swarmCall.isError) issues.push(`Swarm info failed: ${swarmCall.errorText}`);
  const swarm = getSwarmInfo(swarmCall.payload);
  const mode = asString(config.mode || "auto") === "standalone"
    ? "standalone"
    : swarm.active ? "swarm" : "standalone";

  const networksCall = await call(runtime, serverName, "request_json", {
    method: "GET",
    path: `/api/endpoints/${environmentId}/docker/networks`,
  });
  calls.networks = { ok: !networksCall.isError, count: normalizeNetworks(networksCall.payload?.body || networksCall.payload).length, errorText: networksCall.errorText };
  if (networksCall.isError) issues.push(`Network discovery failed: ${networksCall.errorText}`);

  const requiredNetworks = configuredRequiredNetworks.length
    ? configuredRequiredNetworks
    : extractExternalNetworks(composeText);
  const networkCheck = buildNetworkIssues(requiredNetworks, normalizeNetworks(networksCall.payload?.body || networksCall.payload), mode);
  issues.push(...networkCheck.issues);

  const unresolvedPlaceholders = [...composeText.matchAll(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g)]
    .map((match) => match[1])
    .filter((name) => variablesJson[name] === undefined);
  unresolvedPlaceholders.forEach((name) => issues.push(`Template variable "${name}" has no value in variablesJson.`));

  return {
    ok: issues.length === 0,
    canDeploy: issues.length === 0,
    serverName,
    environmentId,
    templateSearch,
    templateId: template ? Number(template.id || template.Id) : null,
    templateTitle: template ? asString(template.title || template.Title) : "",
    templateSource: template ? asString(template.source || config.templateSource || "custom") || "custom" : asString(config.templateSource || "custom"),
    stackName,
    update: Boolean(existingStack),
    existingStackId: existingStack ? Number(existingStack.Id || existingStack.id) : null,
    mode,
    swarmId: swarm.swarmId,
    requiredNetworks,
    networkChecks: networkCheck.details,
    variablesJson,
    issues,
    calls,
  };
}

async function executePortainerDeployTemplate(runtime, node, params = {}) {
  const config = isRecord(params.config) ? params.config : {};
  const storeFrom = asString(config.storeFrom || "portainerDeployState");
  const preflight = isRecord(params.stateJson?.[storeFrom])
    ? params.stateJson[storeFrom]
    : isRecord(runtime.state.stateJson?.[storeFrom])
      ? runtime.state.stateJson[storeFrom]
      : null;

  if (!preflight) {
    return { ok: false, deployed: false, issues: [`Missing preflight state "${storeFrom}".`] };
  }
  if (preflight.canDeploy !== true) {
    return { ok: false, deployed: false, issues: preflight.issues || ["Preflight did not allow deployment."] };
  }
  if (preflight.update && !asPositiveInt(preflight.existingStackId)) {
    return { ok: false, deployed: false, issues: ["Preflight requested update but did not provide existingStackId."] };
  }

  const args = {
    templateId: Number(preflight.templateId),
    stackName: preflight.stackName,
    environmentId: preflight.environmentId,
    mode: preflight.mode,
    update: Boolean(preflight.update),
    ...(preflight.update ? { stackId: Number(preflight.existingStackId) } : {}),
    ...(preflight.mode === "swarm" && preflight.swarmId ? { swarmId: preflight.swarmId } : {}),
    variablesJson: normalizeVariables(preflight.variablesJson),
  };

  const deployCall = await call(runtime, preflight.serverName, "deploy_portainer_template", args);
  return {
    ok: !deployCall.isError,
    deployed: !deployCall.isError,
    serverName: preflight.serverName,
    stackName: preflight.stackName,
    environmentId: preflight.environmentId,
    mode: preflight.mode,
    update: Boolean(preflight.update),
    stackId: preflight.update ? Number(preflight.existingStackId) : null,
    args,
    response: deployCall.payload,
    errorText: deployCall.errorText,
    issues: deployCall.isError ? [deployCall.errorText] : [],
  };
}

async function executePortainerDeployVerify(runtime, node, params = {}) {
  const config = isRecord(params.config) ? params.config : {};
  const stateJson = isRecord(params.stateJson) ? params.stateJson : runtime.state.stateJson;
  const preflight = stateJson[asString(config.preflightStore || "portainerDeployState")] || {};
  const deployResult = stateJson[asString(config.deployStore || "portainerDeployResult")] || {};
  const serverName = asString(config.serverName || preflight.serverName || "adapter-portainer-local");
  const environmentId = asString(config.environmentId || preflight.environmentId || "1");
  const stackName = asString(config.stackName || preflight.stackName || deployResult.stackName);
  const issues = [];

  if (!stackName) issues.push("stackName is required for deploy verification.");

  const stacksCall = await call(runtime, serverName, "list_portainer_stacks", { environmentId });
  if (stacksCall.isError) issues.push(`Stack verification failed: ${stacksCall.errorText}`);
  const stack = findStack(listItems(stacksCall.payload), stackName);
  if (!stack) issues.push(`Stack "${stackName}" was not found after deployment.`);

  const servicesCall = await call(runtime, serverName, "list_portainer_services", {
    environmentId,
    nameContains: stackName,
  });
  const serviceItems = listItems(servicesCall.payload);
  if (servicesCall.isError && preflight.mode === "swarm") {
    issues.push(`Service verification failed: ${servicesCall.errorText}`);
  }
  if (preflight.mode === "swarm" && serviceItems.length === 0) {
    issues.push(`No Swarm services found for stack "${stackName}".`);
  }

  return {
    ok: issues.length === 0,
    verdict: issues.length === 0 ? "pass" : "fail",
    stackName,
    environmentId,
    stack: stack || null,
    serviceCount: serviceItems.length,
    services: serviceItems.map((item) => ({
      id: asString(item.ID || item.Id || item.id),
      name: asString(item.Spec?.Name || item.Name || item.name),
      image: asString(item.Spec?.TaskTemplate?.ContainerSpec?.Image),
    })),
    issues,
  };
}

module.exports = {
  executePortainerDeployTemplate,
  executePortainerDeployVerify,
  executePortainerTemplatePreflight,
};
