function readPath(source, path) {
  const normalizedPath = String(path || "").trim();
  if (!normalizedPath) {
    return undefined;
  }

  const parts = normalizedPath.split(".").filter(Boolean);
  let current = source;

  for (const part of parts) {
    if (!current || typeof current !== "object" || Array.isArray(current)) {
      return undefined;
    }
    current = current[part];
  }

  return current;
}

function normalizePrimitive(value) {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return value.trim();
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  return value;
}

function evaluateCondition(condition, state = {}) {
  if (!condition || typeof condition !== "object" || Array.isArray(condition)) {
    return true;
  }

  const op = String(condition.op || "always").trim().toLowerCase();
  if (op === "always") {
    return true;
  }

  const actual = normalizePrimitive(readPath(state, condition.path));
  const expected = normalizePrimitive(condition.value);

  if (op === "exists") {
    return actual !== undefined && actual !== null && actual !== "";
  }

  if (op === "not_exists") {
    return actual === undefined || actual === null || actual === "";
  }

  if (op === "equals") {
    return actual === expected;
  }

  if (op === "not_equals") {
    return actual !== expected;
  }

  if (op === "truthy") {
    return Boolean(actual);
  }

  if (op === "falsy") {
    return !actual;
  }

  if (op === "in") {
    return Array.isArray(condition.values) && condition.values.map(normalizePrimitive).includes(actual);
  }

  return false;
}

module.exports = {
  evaluateCondition,
  readPath,
};
