const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { PDFParse } = require("pdf-parse");
const { internalApiHeaders } = require("./internal-api");

const apiBaseUrl = process.env.API_BASE_URL || "http://api:4000/api";
const workspaceRoot = process.env.WORKSPACE_ROOT || "/workspaces";
const embeddingProvider = String(process.env.RAG_EMBEDDING_PROVIDER || "ollama").trim().toLowerCase();
const ollamaBaseUrl = process.env.OLLAMA_BASE_URL || "http://ollama:11434";
const ollamaEmbeddingModel = process.env.OLLAMA_EMBEDDING_MODEL || "nomic-embed-text";
const openaiBaseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
const openaiApiKey = process.env.OPENAI_API_KEY || "";
const openaiEmbeddingModel = process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";
const openaiEmbeddingDimensions = Number(process.env.OPENAI_EMBEDDING_DIMENSIONS || 768);

const IGNORED_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", ".turbo", "coverage", "vendor",
]);
const MAX_FILE_BYTES = 512 * 1024;
const ALLOWED_EXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".json", ".yml", ".yaml", ".md", ".mdx",
  ".css", ".html", ".sql", ".py", ".go", ".php", ".prisma", ".txt", ".pdf",
]);

const LANGUAGE_BY_EXT = {
  ".ts": "typescript", ".tsx": "typescript",
  ".js": "javascript", ".jsx": "javascript",
  ".json": "json", ".yml": "yaml", ".yaml": "yaml",
  ".md": "markdown", ".mdx": "markdown",
  ".css": "css", ".html": "html", ".sql": "sql",
  ".py": "python", ".go": "go", ".php": "php", ".prisma": "prisma",
};

async function apiGet(p) {
  const res = await fetch(`${apiBaseUrl}${p}`, { headers: internalApiHeaders() });
  if (!res.ok) throw new Error(`GET ${p} failed: ${res.status}`);
  return res.json();
}

async function apiPost(p, body) {
  const res = await fetch(`${apiBaseUrl}${p}`, {
    method: "POST",
    headers: internalApiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`POST ${p} failed: ${res.status}: ${text.slice(0, 300)}`);
  }
  return res.json();
}

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

function detectLanguage(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".pdf") return "pdf";
  return LANGUAGE_BY_EXT[ext] || "text";
}

function normalizeExtractedPdfText(text) {
  return String(text || "")
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function readIndexableContent(fullPath, ext) {
  if (ext === ".pdf") {
    const fileBuffer = await fs.readFile(fullPath);
    const parser = new PDFParse({ data: fileBuffer });
    try {
      const parsed = await parser.getText();
      return normalizeExtractedPdfText(parsed?.text || "");
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  return await fs.readFile(fullPath, "utf8");
}

/** Mirrors api/src/rag/chunking/markdown-chunking.strategy.ts */
function chunkMarkdown(content) {
  const lines = content.split("\n");
  const chunks = [];
  let sectionStart = 0;
  let sectionTitle = null;
  let sectionLevel = 0;
  const headingRe = /^(#{1,6})\s+(.*)$/;

  const flush = (endExclusive) => {
    const text = lines.slice(sectionStart, endExclusive).join("\n").trim();
    if (text.length > 0) {
      for (const piece of splitByChars(text, 1500)) {
        chunks.push({
          type: "markdown_section",
          symbolName: sectionTitle,
          startLine: sectionStart + 1,
          endLine: endExclusive,
          content: piece,
        });
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(headingRe);
    if (!match) continue;
    const level = match[1].length;
    if (i > sectionStart && level <= (sectionLevel || level)) {
      flush(i);
      sectionStart = i;
    }
    sectionTitle = match[2].trim();
    sectionLevel = level;
  }
  flush(lines.length);

  if (chunks.length === 0 && content.trim().length > 0) {
    chunks.push({ type: "markdown_section", symbolName: null, startLine: 1, endLine: lines.length, content: content.trim() });
  }
  return chunks;
}

function splitByChars(text, maxChars, charOverlap = 150) {
  if (text.length <= maxChars) return [text];
  const pieces = [];
  const step = maxChars - charOverlap;
  for (let i = 0; i < text.length; i += step) {
    pieces.push(text.slice(i, i + maxChars));
    if (i + maxChars >= text.length) break;
  }
  return pieces;
}

/** Mirrors api/src/rag/chunking/line-chunking.strategy.ts */
function chunkGeneric(content, windowSize = 60, overlap = 10, maxChars = 1500) {
  const lines = content.split("\n");
  if (lines.length === 0) return [];
  const chunks = [];
  const step = Math.max(1, windowSize - overlap);
  for (let start = 0; start < lines.length; start += step) {
    const end = Math.min(start + windowSize, lines.length);
    const text = lines.slice(start, end).join("\n").trim();
    if (text.length > 0) {
      for (const piece of splitByChars(text, maxChars)) {
        chunks.push({ type: "generic", symbolName: null, startLine: start + 1, endLine: end, content: piece });
      }
    }
    if (end >= lines.length) break;
  }
  return chunks;
}

function chunkFile(filePath, content) {
  const ext = path.extname(filePath).toLowerCase();
  const rawChunks = ext === ".md" || ext === ".mdx" ? chunkMarkdown(content) : chunkGeneric(content);
  return rawChunks.map((c) => ({ ...c, contentHash: sha256(c.content) }));
}

async function embedBatch(texts) {
  if (embeddingProvider === "openai") {
    if (!openaiApiKey) {
      throw new Error("OPENAI_API_KEY is required when RAG_EMBEDDING_PROVIDER=openai");
    }

    const res = await fetch(`${openaiBaseUrl}/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${openaiApiKey}`,
      },
      body: JSON.stringify({
        model: openaiEmbeddingModel,
        input: texts,
        dimensions: openaiEmbeddingDimensions,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`openai embeddings failed ${res.status}: ${body.slice(0, 500)}`);
    }

    const data = await res.json();
    return Array.isArray(data?.data) ? data.data.map((item) => item.embedding) : [];
  }

  const vectors = [];
  for (const text of texts) {
    const res = await fetch(`${ollamaBaseUrl}/api/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: ollamaEmbeddingModel, prompt: text, options: { num_ctx: 8192 } }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`ollama embeddings failed ${res.status}: ${body.slice(0, 300)}`);
    }
    const data = await res.json();
    vectors.push(data.embedding);
  }
  return vectors;
}

async function walk(rootDir, relativeTo) {
  const out = [];
  async function recurse(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        await recurse(path.join(dir, entry.name));
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) continue;
      const fullPath = path.join(dir, entry.name);
      out.push(path.relative(relativeTo, fullPath));
    }
  }
  await recurse(rootDir);
  return out;
}

async function runRagIndexJob(sourceId) {
  const source = await apiGet(`/rag/sources/${sourceId}`);
  const fullRoot = path.join(workspaceRoot, source.rootPath);

  console.log(`[rag-indexer] indexing source ${sourceId} at ${fullRoot}`);

  let relativePaths;
  try {
    relativePaths = await walk(fullRoot, fullRoot);
  } catch (error) {
    await apiPost(`/rag/sources/${sourceId}/complete`, {
      errorText: `walk failed: ${error.message}`,
    });
    throw error;
  }

  const knownFiles = (await apiGet(`/rag/sources/${sourceId}/files`)).items || [];
  const knownHashByPath = new Map(knownFiles.map((f) => [f.path, f.contentHash]));
  const seenPaths = new Set();

  let indexedCount = 0;
  let skippedCount = 0;

  for (const relPath of relativePaths) {
    seenPaths.add(relPath);
    const fullPath = path.join(fullRoot, relPath);
    let stat;
    try {
      stat = await fs.stat(fullPath);
    } catch {
      continue;
    }
    if (stat.size > MAX_FILE_BYTES) continue;

    const ext = path.extname(relPath).toLowerCase();
    const content = await readIndexableContent(fullPath, ext).catch(() => null);
    if (content === null) continue;

    const contentHash = sha256(content);
    if (knownHashByPath.get(relPath) === contentHash) {
      skippedCount++;
      continue;
    }

    const rawChunks = chunkFile(relPath, content);
    if (rawChunks.length === 0) continue;

    const embeddings = await embedBatch(rawChunks.map((c) => c.content));
    const chunks = rawChunks.map((c, i) => ({ ...c, embedding: embeddings[i] }));

    await apiPost(`/rag/sources/${sourceId}/files`, {
      path: relPath,
      language: detectLanguage(relPath),
      contentHash,
      embeddingModel: embeddingProvider === "openai" ? openaiEmbeddingModel : ollamaEmbeddingModel,
      chunks,
    });
    indexedCount++;
  }

  const deletedPaths = knownFiles.map((f) => f.path).filter((p) => !seenPaths.has(p));
  if (deletedPaths.length > 0) {
    await apiPost(`/rag/sources/${sourceId}/files/deleted`, { paths: deletedPaths });
  }

  await apiPost(`/rag/sources/${sourceId}/complete`, {});
  console.log(
    `[rag-indexer] source ${sourceId} done: indexed=${indexedCount} skipped=${skippedCount} deleted=${deletedPaths.length}`,
  );
}

module.exports = { runRagIndexJob };
