#!/usr/bin/env node
// @ts-check
import { spawn } from "node:child_process";
import { appendFile, copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { parseConfig, resolveBooth, toCsv, toEntry } from "./lib.js";

/** @typedef {import("./lib.js").Entry} Entry */

const ROOT = join(import.meta.dirname, "..");
// holdspace [folder | file.toml] [--open]: entries are saved next to the config, never in this package.
const argv = process.argv.slice(2);
const open = argv.includes("--open"); // also launch the booth in a Chrome incognito window
const first = argv.find((a) => a !== "--open");
const arg = first === undefined ? undefined : resolve(first);
const exists = (/** @type {string} */ p) => stat(p).then(() => true, () => false);
// Anything not named *.toml is an event folder, created if new.
const isDir = arg !== undefined && ((await stat(arg).catch(() => null))?.isDirectory() === true || !arg.endsWith(".toml"));
const booth = resolveBooth(arg, isDir, { example: join(ROOT, "booth.example.toml"), tmp: join(tmpdir(), "holdspace-demo"), dataDir: process.env.DATA_DIR });
booth.config = normalize(booth.config);
if (!(await exists(booth.config))) {
  // A new event folder gets the example and starts right away; a missing .toml file is a typo.
  if (!isDir || arg === undefined) {
    console.error(`no booth config at ${booth.config}`);
    process.exit(1);
  }
  await mkdir(arg, { recursive: true });
  await copyFile(join(ROOT, "booth.example.toml"), booth.config);
  console.log(`created ${booth.config} from the example (edit it and restart to change games)\n`);
}
const cfg = parseConfig(await readFile(booth.config, "utf8"));
const dataDir = booth.dataDir;
const dataFile = join(dataDir, `${cfg.event}.jsonl`);
await mkdir(dataDir, { recursive: true });
const port = Number(process.env.PORT ?? 8787);

/** @returns {Promise<Entry[]>} */
async function readEntries() {
  const text = await readFile(dataFile, "utf8").catch(() => "");
  return text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

/** @type {Record<string, string>} */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".wav": "audio/wav",
  ".txt": "text/plain; charset=utf-8",
};

/** @param {import("node:http").IncomingMessage} req @returns {Promise<unknown>} */
async function readJson(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

const server = createServer(async (req, res) => {
  /** @param {number} status @param {unknown} data */
  const json = (status, data) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (path === "/api/config") return json(200, cfg);
  if (path === "/api/entries") return json(200, await readEntries());
  if (path === "/api/export.csv") {
    return res
      .writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${cfg.event}.csv"` })
      .end(toCsv(await readEntries()));
  }
  if (path === "/api/feedback" && req.method === "POST") {
    const entry = toEntry(await readJson(req), cfg, new Date());
    if (typeof entry === "string") return json(400, { error: entry });
    await appendFile(dataFile, JSON.stringify(entry) + "\n");
    return json(200, { ok: true });
  }
  const name = path === "/" ? "index.html" : decodeURIComponent(path.slice(1));
  if (name.includes("..")) return res.writeHead(400).end("no");
  // Read fresh from disk on every request, so a reload picks up edits to public/.
  const body = await readFile(join(ROOT, "public", name)).catch(() => null);
  if (body === null) return res.writeHead(404).end("not found");
  res.writeHead(200, { "content-type": MIME[extname(name)] ?? "application/octet-stream" }).end(body);
});
// localhost: speech recognition needs a secure context, and localhost is one.
await new Promise((ok) => server.listen(port, "localhost", () => ok(undefined)));
const url = `http://localhost:${port}/`;

// Startup banner: the two pages first, then the files, then the per-game links.
if (booth.demo) console.log("DEMO: feedback is NOT kept (temp folder). Real event: holdspace <folder>\n");
console.log(`booth    ${url}`);
console.log(`results  ${url}results.html`);
console.log(`\nconfig   ${booth.config}`);
console.log(`saving   ${dataFile}`);
if (cfg.games.length > 1) {
  const w = Math.max(...cfg.games.map((g) => g.id.length));
  console.log("\none game per window:");
  for (const g of cfg.games) console.log(`  ${g.id.padEnd(w)}  ${url}?game=${g.id}`);
}

if (open) {
  const chrome = process.env.CHROME ?? (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "google-chrome");
  spawn(chrome, ["--incognito", url], { stdio: "ignore", detached: true }).unref();
}
