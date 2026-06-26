import { build } from "esbuild";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, "..");

await build({
  entryPoints: [path.join(webRoot, "react-task-workflow", "index.jsx")],
  bundle: true,
  outfile: path.join(webRoot, "public", "assets", "task-workflow-builder.js"),
  format: "iife",
  target: ["es2020"],
  jsx: "automatic",
  minify: true,
  loader: {
    ".css": "css",
  },
  logLevel: "info",
});
