#!/usr/bin/env node
// Stays JavaScript: Node runs this published bin directly and does not strip types in node_modules.
// @ts-check
import { spawn } from "node:child_process";
import { appendFile, constants, copyFile, mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { basename, join, extname, normalize, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { styleText } from "node:util";
import { cardOf, dataHome, entriesName, isPath, parseConfig, resolveBooth, toCsv, toEntry, toToml, uniqueSlug } from "./lib.js";

/** @typedef {import("./lib.js").Entry} Entry */
/** @typedef {import("./lib.js").Config} Config */

const ROOT = join(import.meta.dirname, "..");
const EXAMPLE = join(ROOT, "booth.example.toml");
const USAGE = "usage: holdspace [event name | folder | file.toml]";
const HELP = `holdspace -- a walk-up voice feedback stand in Google Chrome

  npx holdspace "Spring Jam"   open the event, or create it
  npx holdspace                list your events and pick one
  npx holdspace ./my-event     an event folder of your own

The setup page opens in Chrome: edit the cards, open the booth, read the answers.`;
// One run serves one event:
// holdspace              asks for the event name (a new one, or one listed)
// holdspace <name>       that event in the per-user folder, created if new
// holdspace <folder>     an event folder of your own (has a / or starts with .), created if new
// holdspace <file.toml>
// Color only for a person at a terminal; NO_COLOR turns it off.
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
/** @param {Parameters<typeof styleText>[0]} s @param {string} t */
const paint = (s, t) => (tty ? styleText(s, t) : t);
let isNew = false;
const exists = (/** @type {string} */ p) =>
  stat(p).then(
    () => true,
    () => false,
  );
// An empty HOLDSPACE_HOME is unset: normalize("") would resolve to the cwd, not the default home.
const HOME = normalize(process.env.HOLDSPACE_HOME || dataHome(process.platform, process.env, homedir()));

/** @returns {Promise<string[]>} the event folders in HOME */
async function listEvents() {
  const dirs = await readdir(HOME, { withFileTypes: true }).catch(() => []);
  const out = [];
  for (const d of dirs) if (d.isDirectory() && (await exists(join(HOME, d.name, "booth.toml")))) out.push(d.name);
  return out;
}

/** One line of input at the terminal; Ctrl+C quits. @param {string} q */
async function ask(q) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.on("SIGINT", () => process.exit(130));
  const answer = (await rl.question(q)).trim();
  rl.close();
  return answer;
}

/** Asks at the terminal which event to run. @returns {Promise<string>} */
async function askEvent() {
  if (!process.stdin.isTTY) {
    console.error(USAGE);
    process.exit(1);
  }
  const events = await listEvents();
  if (events.length) console.log("\n" + paint("dim", "Your events") + "\n" + events.map((e, i) => `  ${paint("cyan", String(i + 1))}  ${e}`).join("\n") + "\n");
  let answer = "";
  while (!answer) answer = await ask(events.length ? "Event number, or a name for a new one: " : `\nName the event ${paint("dim", "(e.g. Spring Jam)")}: `);
  return events[Number(answer) - 1] ?? answer;
}

const named = process.argv[2];
if (named === "-h" || named === "--help") {
  console.log(HELP);
  process.exit(0);
}
// PORT must be a real port before anything else happens: an invalid one stops the start with one line.
const rawPort = process.env.PORT ?? "8787";
const port = /^\d+$/.test(rawPort) ? Number(rawPort) : NaN;
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`invalid PORT "${rawPort}": expected an integer from 1 to 65535, for example PORT=8788`);
  process.exit(1);
}
const arg = named ?? (await askEvent());
if (arg.startsWith("-")) {
  console.error(USAGE);
  process.exit(1);
}
/** @type {string} */
let configPath;
if (isPath(arg)) {
  // A folder of your own, created if new; a missing .toml file is a typo.
  const full = resolve(arg);
  const isDir = !full.endsWith(".toml");
  configPath = normalize(resolveBooth(full, isDir).config);
  if (!(await exists(configPath))) {
    if (!isDir) {
      console.error(`no booth config at ${configPath}`);
      process.exit(1);
    }
    await mkdir(full, { recursive: true });
    await copyFile(EXAMPLE, configPath, constants.COPYFILE_EXCL);
    isNew = true;
  }
} else {
  // An event name: its folder in HOME, named after it; a new one starts from the example cards.
  const dir = join(HOME, uniqueSlug(arg, [], "event"));
  configPath = join(dir, "booth.toml");
  if (!(await exists(configPath))) {
    // A typed name that matches none of the events is often a typo: list them and ask first.
    const events = named !== undefined && process.stdin.isTTY ? await listEvents() : [];
    if (events.length) {
      console.log("\n" + paint("dim", "Your events") + "\n" + events.map((e) => `  ${e}`).join("\n") + "\n");
      if (!/^y(es)?$/i.test(await ask(`Create a new event "${arg}"? (y/N) `))) process.exit(0);
    }
    await mkdir(dir, { recursive: true });
    const text = toToml({ ...parseConfig(await readFile(EXAMPLE, "utf8")), title: arg });
    await writeFile(configPath, text, { flag: "wx" }); // never over an existing config
    isNew = true;
  }
}

/** The event this run serves: its config file, its config, its entries file. */
/** @type {Config} */
let startCfg;
try {
  startCfg = parseConfig(await readFile(configPath, "utf8"));
} catch (err) {
  // A broken booth.toml is never replaced: say which file and what is wrong, then stop.
  console.error(`${configPath}\n  ${err instanceof Error ? err.message.replace(/\n/g, "\n  ") : err}`);
  if (await exists(configPath + ".bak")) console.error(`\nthe version before the last edit is in ${configPath}.bak`);
  process.exit(1);
}
const live = { config: configPath, dataFile: "", cfg: startCfg };
live.dataFile = join(configPath, "..", entriesName(live.cfg));

async function load() {
  live.cfg = parseConfig(await readFile(live.config, "utf8"));
}

/** @returns {Promise<Entry[]>} */
async function readEntries() {
  /** @type {string} */
  let text;
  try {
    text = await readFile(live.dataFile, "utf8");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return [];
    throw new Error(`${live.dataFile}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
  /** @type {Entry[]} */
  const entries = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === lines.length - 1 && line === "") continue; // only the final newline is not an answer
    /** @type {unknown} */
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      // Fail closed: a bad line is named, never skipped, so no answer is hidden or an id reused.
      throw new Error(`${live.dataFile}: line ${i + 1} is not valid JSON`);
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error(`${live.dataFile}: line ${i + 1} is not an entry object`);
    }
    const e = /** @type {Record<string, unknown>} */ (entry);
    // Legacy entries may lack card/question (the card was `game` once); every field that is
    // present keeps its type, and ts/text are non-empty strings -- without them the line is not an answer.
    if (
      typeof e.ts !== "string" ||
      e.ts === "" ||
      Number.isNaN(Date.parse(e.ts)) ||
      typeof e.text !== "string" ||
      e.text === "" ||
      (e.card !== undefined && e.card !== null && typeof e.card !== "string") ||
      (e.question !== undefined && typeof e.question !== "string") ||
      (e.unsent !== undefined && typeof e.unsent !== "boolean") ||
      (e.game !== undefined && e.game !== null && typeof e.game !== "string")
    ) {
      throw new Error(`${live.dataFile}: line ${i + 1} has invalid entry fields`);
    }
    entries.push(/** @type {Entry} */ (entry));
  }
  return entries;
}

// Data safety: entries are only ever appended; config writes go through a temp file and a rename,
// so a crash never leaves half a booth.toml; the config as it was before this run's first edit
// stays in booth.toml.bak. Every mutation runs one at a time, and the entry reads that must see a
// consistent file join the same queue, so concurrent requests cannot interleave file writes.
/** @type {Promise<void>} */
let pending = Promise.resolve();
/**
 * Runs fn after every earlier queued job; a job that throws does not block the queue.
 * @template T
 * @param {() => Promise<T>} fn @returns {Promise<T>}
 */
function serialized(fn) {
  const run = pending.then(fn);
  pending = run.then(
    () => {},
    () => {},
  );
  return run;
}
const backedUp = new Set();
/** @param {string} config @param {string} text */
async function writeConfig(config, text) {
  if (!backedUp.has(config)) {
    await copyFile(config, config + ".bak");
    backedUp.add(config);
  }
  await writeFile(config + ".tmp", text);
  await rename(config + ".tmp", config);
}

/** What the setup page shows: the config, the event and its folder. */
function setupState() {
  const folder = join(live.config, "..");
  return { cfg: live.cfg, event: basename(folder), folder };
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

const MAX_JSON_BYTES = 1024 * 1024;

/** A request failure with its HTTP status. */
class RequestError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Reads a JSON object body up to 1 MiB. A malformed body is a 400 "invalid JSON body"; a valid
 *  JSON value that is not an object is a 400 body-shape error. Larger bodies are 413 and never
 *  reach a handler. @param {import("node:http").IncomingMessage} req @returns {Promise<Record<string, unknown>>} */
async function readJsonObject(req) {
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  let tooLarge = Number(req.headers["content-length"]) > MAX_JSON_BYTES;
  for await (const chunk of req) {
    // Drain an oversized body without retaining it or destroying the socket before 413.
    if (tooLarge) continue;
    size += chunk.length;
    if (size > MAX_JSON_BYTES) {
      tooLarge = true;
      chunks.length = 0;
    } else chunks.push(chunk);
  }
  if (tooLarge) throw new RequestError(413, `JSON body exceeds the ${MAX_JSON_BYTES}-byte limit`);
  const body = Buffer.concat(chunks).toString("utf8");
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error("invalid JSON body");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("body must be a JSON object");
  }
  return /** @type {Record<string, unknown>} */ (parsed);
}

/** Security headers on every response: no MIME sniffing, no referrer, no framing. The CSP keeps
 *  'self' for the external scripts, self-hosted fonts, sample audio and API fetches; the self-test
 *  page carries one inline <style> block, so styles also allow 'unsafe-inline'. Web Speech needs no directive. */
const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'",
};

/** The only Host values that may talk to this server: loopback names with its actual port. A
 *  rebinding domain is none of these, so it is refused before any route runs. */
const LOOPBACK_HOSTS = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);

/** Known API paths and their methods: a wrong method is a 405 with Allow, never a static 404
 *  or a successful read. @type {Record<string, string[]>} */
const API_METHODS = {
  "/api/config": ["GET", "PUT"],
  "/api/entries": ["GET"],
  "/api/export.csv": ["GET"],
  "/api/feedback": ["POST"],
  "/api/setup": ["GET"],
};

/** API mutations accept only a JSON media type (a charset parameter is fine): a text/plain simple
 *  request is a cross-site request and is refused before its body is read.
 *  @param {import("node:http").IncomingMessage} req */
function hasJsonType(req) {
  const type = req.headers["content-type"];
  return typeof type === "string" && type.split(";", 1)[0].trim().toLowerCase() === "application/json";
}

const server = createServer(async (req, res) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  /** @param {number} status @param {unknown} data */
  const json = (status, data) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  const method = req.method ?? "GET";
  const host = req.headers.host;
  if (typeof host !== "string" || !LOOPBACK_HOSTS.has(host.toLowerCase())) {
    req.resume(); // drain the socket without reading the body
    return res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }).end("forbidden");
  }
  try {
    const allowed = API_METHODS[path];
    if (allowed) {
      if (!allowed.includes(method)) {
        req.resume();
        return res.writeHead(405, { allow: allowed.join(", "), "content-type": "text/plain; charset=utf-8" }).end("method not allowed");
      }
      // Every non-GET method on an API path is a mutation with a JSON body.
      if (method !== "GET" && !hasJsonType(req)) {
        req.resume();
        return json(415, { error: "content-type must be application/json" });
      }
      if (path === "/api/config" && method === "GET") return json(200, live.cfg);
      if (path === "/api/entries") return json(200, await serialized(readEntries));
      if (path === "/api/export.csv") {
        const entries = await serialized(readEntries);
        return res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="answers.csv"` }).end(toCsv(entries));
      }
      if (path === "/api/feedback") {
        const body = await readJsonObject(req);
        const entry = toEntry(body, live.cfg, new Date());
        if (typeof entry === "string") return json(400, { error: entry });
        await serialized(() => appendFile(live.dataFile, JSON.stringify(entry) + "\n"));
        return json(200, { ok: true });
      }
      if (path === "/api/setup") return json(200, setupState());
      // path === "/api/config" && method === "PUT": the setup page edits the title and the cards;
      // the language stays.
      const b = await readJsonObject(req);
      const state = await serialized(async () => {
        // A new card gets its id once, from its name; the id stays when the name changes (entries use it).
        // Ids already in the entries stay taken, so a new card never inherits a removed card's answers.
        /** @type {any[]} */
        const sent = Array.isArray(b.cards) ? b.cards : [];
        for (const c of sent) {
          if (typeof c !== "object" || c === null || Array.isArray(c)) throw new Error("each card must be an object");
        }
        /** @type {string[]} */
        const ids = [...sent.map((c) => c.id).filter(Boolean), ...live.cfg.cards.map((c) => c.id), ...(await readEntries()).map((e) => cardOf(e) ?? "")];
        const cards = sent.map((c) => {
          // Keep client-controlled keys out of the TOML; parseConfig validates these fields below.
          const clean = { id: c.id, name: c.name, question: c.question, color: c.color, hints: c.hints };
          if (clean.id) return clean;
          const id = uniqueSlug(String(clean.name ?? ""), ids, "card");
          ids.push(id);
          return { ...clean, id };
        });
        const text = toToml({ ...live.cfg, title: String(b.title ?? ""), cards });
        parseConfig(text); // throws on a bad or missing card: nothing is written
        await writeConfig(live.config, text);
        await load();
        return setupState();
      });
      return json(200, state);
    }
    const name = path === "/" ? "index.html" : path === "/setup" ? "setup.html" : decodeURIComponent(path.slice(1));
    if (name.includes("..")) return res.writeHead(400).end("no");
    // Read fresh from disk on every request, so a reload picks up edits to public/.
    const body = await readFile(join(ROOT, "public", name)).catch(() => null);
    if (body === null) return res.writeHead(404).end("not found");
    res.writeHead(200, { "content-type": MIME[extname(name)] ?? "application/octet-stream" }).end(body);
  } catch (err) {
    if (err instanceof RequestError) {
      req.resume();
      return json(err.status, { error: err.message });
    }
    json(400, { error: err instanceof Error ? err.message : String(err) });
  }
});
// localhost: speech recognition needs a secure context, and localhost is one.
await new Promise((ok) => {
  server.once("error", (/** @type {NodeJS.ErrnoException} */ err) => {
    if (err.code === "EADDRINUSE") {
      // Never suggest an invalid port: the neighbour of 65535 is 65534.
      const alt = port === 65535 ? port - 1 : port + 1;
      console.error(`Port ${port} is in use: is holdspace already running? Close it, or start with PORT=${alt}.`);
    } else if (err.code === "EACCES") {
      console.error(`Port ${port} is privileged: start with a port above 1024, for example PORT=8788.`);
    } else {
      console.error(`Cannot listen on port ${port}: ${err.message}`);
    }
    process.exit(1);
  });
  server.listen(port, "localhost", () => ok(undefined));
});
const url = `http://localhost:${port}/`;
const setupUrl = `${url}setup`;

// Startup lines: the event, its two pages, where its files are, then the one next step.
const pad = (/** @type {string} */ s) => s.padEnd(8);
const folder = join(live.config, "..");
console.log(`\n  ${pad("event")}${paint("bold", basename(folder))}${isNew ? paint("green", "  new") : ""}`);
console.log(`  ${pad("setup")}${paint("cyan", setupUrl)}`);
console.log(`  ${pad("booth")}${paint("cyan", url)}`);
console.log(`  ${pad("files")}${paint("dim", folder)}\n`);

// A person at a terminal gets the setup page in Chrome; test runs (no terminal) open nothing.
if (process.stdout.isTTY) {
  const quit = paint("dim", "Ctrl+C stops the booth.");
  const opened = await openChrome(setupUrl);
  console.log(opened ? `  Setup page opened in Chrome. ${quit}\n` : `  Open ${paint("cyan", setupUrl)} in Google Chrome. ${quit}\n`);
}

/** Opens a page in Google Chrome (CHROME=/path overrides). @param {string} page @returns {Promise<boolean>} */
async function openChrome(page) {
  /** @type {[string, string[]] | undefined} */
  let cmd;
  if (process.env.CHROME) cmd = [process.env.CHROME, [page]];
  else if (process.platform === "darwin") cmd = ["open", ["-a", "Google Chrome", page]];
  else if (process.platform === "win32") {
    // Chrome installs for all users (Program Files) or for one user (LocalAppData).
    const roots = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) {
      const exe = join(/** @type {string} */ (r), "Google/Chrome/Application/chrome.exe");
      if (await exists(exe)) {
        cmd = [exe, [page]];
        break;
      }
    }
  } else cmd = ["google-chrome", [page]];
  if (!cmd) return false;
  const child = spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true });
  child.unref();
  // "open -a" reports a missing app by its exit code; a missing binary is a spawn error.
  return new Promise((ok) => {
    child.once("error", () => ok(false));
    child.once("exit", (code) => ok(code === 0));
    if (cmd[0] !== "open") child.once("spawn", () => ok(true));
  });
}
