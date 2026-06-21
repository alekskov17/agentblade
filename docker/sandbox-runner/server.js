const http = require("http");
const fs = require("fs");
const path = require("path");

const port = Number(process.env.PORT || 4010);
const workspaceRoot = process.env.WORKSPACE_ROOT || "/workspaces";

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function resolveWorkspacePath(relativePath = "") {
  const resolved = path.resolve(workspaceRoot, relativePath);
  const normalizedRoot = path.resolve(workspaceRoot);
  if (!resolved.startsWith(normalizedRoot)) {
    throw new Error("Path escapes workspace root");
  }
  return resolved;
}

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    json(res, 200, {
      ok: true,
      service: "sandbox-runner",
      workspaceRoot
    });
    return;
  }

  if (req.url === "/") {
    json(res, 200, {
      service: "sandbox-runner",
      status: "bootstrap",
      capabilities: ["health", "workspace-path-guard"]
    });
    return;
  }

  if (req.url && req.url.startsWith("/workspace/resolve")) {
    const query = new URL(req.url, "http://localhost").searchParams;
    const relativePath = query.get("path") || "";
    try {
      const resolved = resolveWorkspacePath(relativePath);
      const exists = fs.existsSync(resolved);
      json(res, 200, { ok: true, resolved, exists });
    } catch (error) {
      json(res, 400, { ok: false, error: error.message });
    }
    return;
  }

  json(res, 404, { error: "Not found" });
});

server.listen(port, () => {
  console.log(`sandbox-runner listening on ${port}`);
});
