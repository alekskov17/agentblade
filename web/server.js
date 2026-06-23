const http = require("http");
const fs = require("fs");
const path = require("path");

const port = 3000;
const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000/api";
const publicDir = path.join(__dirname, "public");

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function sendFile(res, filePath) {
  const ext = path.extname(filePath);
  const contentType = contentTypes[ext] || "application/octet-stream";

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(error.code === "ENOENT" ? 404 : 500, {
        "Content-Type": "text/plain; charset=utf-8",
      });
      res.end(error.code === "ENOENT" ? "Not found" : "Internal server error");
      return;
    }

    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
  });
}

function sendConfig(res) {
  const body = `window.__APP_CONFIG__ = ${JSON.stringify({ apiBaseUrl })};`;
  res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
  res.end(body);
}

http
  .createServer((req, res) => {
    const requestPath = new URL(req.url, `http://${req.headers.host}`).pathname;

    if (requestPath === "/config.js") {
      sendConfig(res);
      return;
    }

    const normalizedPath = requestPath === "/"
      ? "/index.html"
      : requestPath;
    const resolvedPath = path.join(publicDir, normalizedPath);

    if (!resolvedPath.startsWith(publicDir)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    sendFile(res, resolvedPath);
  })
  .listen(port, () => {
    console.log(`web listening on ${port}`);
  });
