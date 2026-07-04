const http = require("http");
const fs = require("fs");
const path = require("path");

const port = process.env.PORT || 3000;
const apiBaseUrl = process.env.API_BASE_URL || "http://localhost:4000/api";
const distDir = path.join(__dirname, "dist");

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

function sendFile(res, filePath) {
  const ext = path.extname(filePath);
  const contentType = contentTypes[ext] || "application/octet-stream";
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(err.code === "ENOENT" ? 404 : 500, { "Content-Type": "text/plain" });
      res.end(err.code === "ENOENT" ? "Not found" : "Internal server error");
      return;
    }
    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
  });
}

function sendSpa(res) {
  sendFile(res, path.join(distDir, "index.html"));
}

function sendConfig(res) {
  const body = `window.__APP_CONFIG__ = ${JSON.stringify({ apiBaseUrl })};`;
  res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
  res.end(body);
}

http
  .createServer((req, res) => {
    const reqPath = new URL(req.url, `http://${req.headers.host}`).pathname;

    if (reqPath === "/config.js") {
      sendConfig(res);
      return;
    }

    const resolved = path.join(distDir, reqPath);
    if (!resolved.startsWith(distDir)) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Forbidden");
      return;
    }

    // Static asset (has extension) → serve directly or 404
    if (path.extname(reqPath)) {
      sendFile(res, resolved);
      return;
    }

    // SPA route → always return index.html
    sendSpa(res);
  })
  .listen(port, () => {
    console.log(`web listening on ${port}`);
  });
