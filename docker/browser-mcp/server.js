import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import puppeteer from "puppeteer-core";
import { z } from "zod";

const PORT = Number(process.env.PORT || 4020);
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || "/usr/bin/chromium";
const BROWSER_TIMEOUT = Number(process.env.BROWSER_TIMEOUT || 30000);

// Shared browser instance with auto-restart on crash
let browserInstance = null;

async function getBrowser() {
  if (browserInstance) {
    try {
      // Quick health check
      await browserInstance.version();
      return browserInstance;
    } catch {
      browserInstance = null;
    }
  }

  browserInstance = await puppeteer.launch({
    executablePath: CHROMIUM_PATH,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-first-run",
      "--no-zygote",
      "--single-process",
      "--disable-extensions",
    ],
  });

  browserInstance.on("disconnected", () => {
    browserInstance = null;
  });

  return browserInstance;
}

async function withPage(fn) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.setUserAgent(
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
  );
  try {
    return await fn(page);
  } finally {
    await page.close().catch(() => {});
  }
}

// Extract readable text from a page — strips scripts, styles, nav boilerplate
async function extractPageText(page) {
  return page.evaluate(() => {
    const remove = ["script", "style", "noscript", "iframe", "svg", "nav", "footer", "header", "aside"];
    remove.forEach((tag) => {
      document.querySelectorAll(tag).forEach((el) => el.remove());
    });
    return (document.body?.innerText || document.documentElement?.innerText || "").trim();
  });
}

function buildMcpServer() {
  const server = new McpServer({ name: "system-browser", version: "0.1.0" });

  // ── web_search ──────────────────────────────────────────────────────────────
  server.registerTool("web_search", {
    title: "Web Search",
    description:
      "Searches the web using DuckDuckGo and returns a list of results with titles, URLs and snippets. " +
      "Use this to find current information, news, documentation, or any topic that requires up-to-date web data.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      query: z.string().describe("The search query"),
      max_results: z.number().int().min(1).max(20).optional().describe("Maximum number of results. Default: 8."),
    },
  }, async ({ query, max_results = 8 }) => {
    const results = await withPage(async (page) => {
      const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: BROWSER_TIMEOUT });

      return page.evaluate((limit) => {
        const items = [];
        document.querySelectorAll(".result").forEach((el) => {
          if (items.length >= limit) return;
          const titleEl = el.querySelector(".result__title a, .result__a");
          const snippetEl = el.querySelector(".result__snippet");
          const urlEl = el.querySelector(".result__url");
          const title = titleEl?.innerText?.trim();
          const snippet = snippetEl?.innerText?.trim();
          const href = titleEl?.href || "";
          const displayUrl = urlEl?.innerText?.trim() || "";
          if (title && href && !href.startsWith("https://duckduckgo.com")) {
            items.push({ title, url: href, displayUrl, snippet: snippet || "" });
          }
        });
        return items;
      }, max_results);
    });

    const text = results.length
      ? results.map((r, i) =>
          `[${i + 1}] ${r.title}\n    URL: ${r.url}\n    ${r.snippet}`
        ).join("\n\n")
      : "No results found.";

    return {
      content: [{ type: "text", text }],
      structuredContent: { query, results },
    };
  });

  // ── browser_open ────────────────────────────────────────────────────────────
  server.registerTool("browser_open", {
    title: "Open Web Page",
    description:
      "Opens a URL in a headless browser and returns the page's text content. " +
      "Use this to read the full content of a specific webpage, article, or documentation page.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      url: z.string().describe("The URL to open"),
      wait_for: z.enum(["domcontentloaded", "networkidle0", "networkidle2"]).optional()
        .describe("When to consider page loaded. Default: domcontentloaded."),
      max_chars: z.number().int().positive().max(50000).optional()
        .describe("Max characters of text to return. Default: 8000."),
    },
  }, async ({ url, wait_for = "domcontentloaded", max_chars = 8000 }) => {
    const result = await withPage(async (page) => {
      await page.goto(url, { waitUntil: wait_for, timeout: BROWSER_TIMEOUT });
      const title = await page.title();
      const finalUrl = page.url();
      const text = await extractPageText(page);
      return { title, url: finalUrl, text: text.slice(0, max_chars) };
    });

    return {
      content: [{ type: "text", text: `Title: ${result.title}\nURL: ${result.url}\n\n${result.text}` }],
      structuredContent: result,
    };
  });

  // ── browser_screenshot ──────────────────────────────────────────────────────
  server.registerTool("browser_screenshot", {
    title: "Screenshot Web Page",
    description:
      "Takes a screenshot of a URL and returns it as a base64 PNG image. " +
      "Use this to visually inspect a webpage, check a UI, or capture content that is hard to extract as text.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      url: z.string().describe("The URL to screenshot"),
      full_page: z.boolean().optional().describe("Capture the full scrollable page. Default: false (viewport only)."),
    },
  }, async ({ url, full_page = false }) => {
    const result = await withPage(async (page) => {
      await page.goto(url, { waitUntil: "networkidle2", timeout: BROWSER_TIMEOUT });
      const title = await page.title();
      const screenshot = await page.screenshot({ fullPage: full_page, encoding: "base64", type: "png" });
      return { title, url: page.url(), screenshot: String(screenshot) };
    });

    return {
      content: [
        { type: "text", text: `Title: ${result.title}\nURL: ${result.url}` },
        { type: "image", data: result.screenshot, mimeType: "image/png" },
      ],
      structuredContent: { title: result.title, url: result.url },
    };
  });

  // ── browser_extract_links ───────────────────────────────────────────────────
  server.registerTool("browser_extract_links", {
    title: "Extract Links from Page",
    description:
      "Opens a URL and returns all hyperlinks found on the page with their text and href. " +
      "Useful for discovering related pages, navigation structure, or finding specific links.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      url: z.string().describe("The URL to extract links from"),
      filter: z.string().optional().describe("Optional substring filter — only return links whose href or text contains this string."),
      max_links: z.number().int().positive().max(200).optional().describe("Max links to return. Default: 50."),
    },
  }, async ({ url, filter, max_links = 50 }) => {
    const links = await withPage(async (page) => {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: BROWSER_TIMEOUT });

      const all = await page.evaluate(() =>
        Array.from(document.querySelectorAll("a[href]")).map((a) => ({
          text: a.innerText?.trim() || "",
          href: a.href || "",
        }))
      );

      return all
        .filter((l) => l.href && !l.href.startsWith("javascript:"))
        .filter((l) => !filter || l.href.includes(filter) || l.text.includes(filter))
        .slice(0, max_links);
    });

    const text = links.map((l) => `${l.text || "(no text)"} — ${l.href}`).join("\n");
    return {
      content: [{ type: "text", text: text || "No links found." }],
      structuredContent: { url, links },
    };
  });

  return server;
}

// Express app — one MCP session per request (stateless)
const app = express();
app.use(express.json());

app.post("/mcp", async (req, res) => {
  const server = buildMcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[browser-mcp] request error:", err?.message);
    if (!res.headersSent) {
      res.status(500).json({ error: String(err?.message) });
    }
  }
});

app.get("/mcp", (_, res) => {
  res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
});

app.get("/health", (_, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`[browser-mcp] listening on :${PORT}`);
  // Pre-warm browser
  getBrowser().then(() => console.log("[browser-mcp] browser ready")).catch((e) => console.error("[browser-mcp] browser launch failed:", e.message));
});
