function internalApiHeaders(extra = {}) {
  const token = String(process.env.INTERNAL_API_TOKEN || "").trim();
  return {
    ...extra,
    ...(token ? { "x-internal-api-key": token } : {}),
  };
}

module.exports = { internalApiHeaders };
