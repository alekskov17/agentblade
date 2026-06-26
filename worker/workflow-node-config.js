function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readPath(source, path) {
  const normalizedPath = String(path || "").trim();
  if (!normalizedPath) {
    return undefined;
  }

  const parts = normalizedPath.split(".").filter(Boolean);
  let current = source;

  for (const part of parts) {
    if (!isRecord(current)) {
      return undefined;
    }
    current = current[part];
  }

  return current;
}

function resolveTemplateString(template, state) {
  const value = String(template || "");
  const exactMatch = value.match(/^\{\{\s*([^}]+?)\s*\}\}$/);
  if (exactMatch) {
    return readPath(state, exactMatch[1]);
  }

  return value.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, path) => {
    const resolved = readPath(state, path);
    if (resolved === undefined || resolved === null) {
      return "";
    }
    if (typeof resolved === "string" || typeof resolved === "number" || typeof resolved === "boolean") {
      return String(resolved);
    }
    return JSON.stringify(resolved);
  });
}

function resolveNodeConfigTemplates(value, state) {
  if (typeof value === "string") {
    return resolveTemplateString(value, state);
  }

  if (Array.isArray(value)) {
    return value.map((item) => resolveNodeConfigTemplates(item, state));
  }

  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, resolveNodeConfigTemplates(item, state)])
    );
  }

  return value;
}

module.exports = {
  resolveNodeConfigTemplates,
};
