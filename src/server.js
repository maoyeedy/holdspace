#!/usr/bin/env node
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
const exists = (/** @type {string} */ p) => stat(p).then(() => true, () => false);
const HOME = normalize(process.env.HOLDSPACE_HOME ?? dataHome(process.platform, process.env, homedir()));

/** @returns {Promise<string[]>} the event folders in HOME */
async function listEvents() {
  const dirs = await readdir(HOME, { withFileTypes: true }).catch(() => []);
  const out = [];
  for (const d of dirs) if (d.isDirectory() && (await exists(join(HOME, d.name, "booth.toml")))) out.push(d.name);
  return out;
}

/** Asks at the terminal which event to run. @returns {Promise<string>} */
async function askEvent() {
  if (!process.stdin.isTTY) {
    console.error(USAGE);
    process.exit(1);
  }
  const events = await listEvents();
  if (events.length) console.log("\n" + paint("dim", "events") + "\n" + events.map((e, i) => `  ${paint("cyan", String(i + 1))}  ${e}`).join("\n") + "\n");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let answer = "";
  while (!answer) answer = (await rl.question(events.length ? "event name, or a number above: " : "\nevent name: ")).trim();
  rl.close();
  return events[Number(answer) - 1] ?? answer;
}

/** Asks a yes/no question at the terminal. @param {string} q */
async function confirm(q) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const yes = /^y(es)?$/i.test((await rl.question(q)).trim());
  rl.close();
  return yes;
}

const named = process.argv[2];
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
    // A typed name that matches no event is often a typo: list the events and ask first.
    if (named !== undefined && process.stdin.isTTY) {
      const events = await listEvents();
      if (events.length) console.log("\n" + paint("dim", "events") + "\n" + events.map((e) => `  ${e}`).join("\n") + "\n");
      if (!(await confirm(`"${arg}" is a new event. Create it? (y/N) `))) process.exit(0);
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
const port = Number(process.env.PORT ?? 8787);

/** @returns {Promise<Entry[]>} */
async function readEntries() {
  const text = await readFile(live.dataFile, "utf8").catch(() => "");
  return text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

// Data safety: entries are only ever appended; config writes go through a temp file and a rename,
// so a crash never leaves half a booth.toml; the config as it was before this run's first edit
// stays in booth.toml.bak.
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

/** What the setup page shows: the config, where it is, how many answers. */
async function setupState() {
  return { cfg: live.cfg, folder: join(live.config, ".."), config: live.config, dataFile: live.dataFile, entries: (await readEntries()).length };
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

/** @param {import("node:http").IncomingMessage} req @returns {Promise<any>} */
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
  const method = req.method ?? "GET";
  try {
    if (path === "/api/config" && method === "GET") return json(200, live.cfg);
    if (path === "/api/entries") return json(200, await readEntries());
    if (path === "/api/export.csv") {
      return res
        .writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="answers.csv"` })
        .end(toCsv(await readEntries()));
    }
    if (path === "/api/feedback" && method === "POST") {
      const body = await readJson(req);
      const entry = toEntry(body, live.cfg, new Date());
      if (typeof entry === "string") return json(400, { error: entry });
      await appendFile(live.dataFile, JSON.stringify(entry) + "\n");
      return json(200, { ok: true });
    }
    if (path === "/api/setup") return json(200, await setupState());
    if (path === "/api/config" && method === "PUT") {
      // The setup page edits the title and the cards; the language stays.
      const b = (await readJson(req)) ?? {};
      // A new card gets its id once, from its name; the id stays when the name changes (entries use it).
      // Ids already in the entries stay taken, so a new card never inherits a removed card's answers.
      /** @type {any[]} */
      const sent = Array.isArray(b.cards) ? b.cards : [];
      /** @type {string[]} */
      const ids = [...sent.map((c) => c.id).filter(Boolean), ...live.cfg.cards.map((c) => c.id), ...(await readEntries()).map((e) => cardOf(e) ?? "")];
      const cards = sent.map((c) => {
        if (c.id) return c;
        const id = uniqueSlug(String(c.name ?? ""), ids, "card");
        ids.push(id);
        return { ...c, id };
      });
      const text = toToml({ ...live.cfg, title: String(b.title ?? ""), cards });
      parseConfig(text); // throws on a bad or missing card: nothing is written
      await writeConfig(live.config, text);
      await load();
      return json(200, await setupState());
    }
    const name = path === "/" ? "index.html" : path === "/setup" || path === "/results" ? `${path.slice(1)}.html` : decodeURIComponent(path.slice(1));
    if (name.includes("..")) return res.writeHead(400).end("no");
    // Read fresh from disk on every request, so a reload picks up edits to public/.
    const body = await readFile(join(ROOT, "public", name)).catch(() => null);
    if (body === null) return res.writeHead(404).end("not found");
    res.writeHead(200, { "content-type": MIME[extname(name)] ?? "application/octet-stream" }).end(body);
  } catch (err) {
    json(400, { error: err instanceof Error ? err.message : String(err) });
  }
});
// localhost: speech recognition needs a secure context, and localhost is one.
await new Promise((ok) => server.listen(port, "localhost", () => ok(undefined)));
const url = `http://localhost:${port}/`;

// Startup banner: the event, the pages to open, then where its files are.
const pad = (/** @type {string} */ s) => s.padEnd(9);
const folder = join(live.config, "..");
console.log(`\n  ${pad("event")}${paint("bold", basename(folder))}${isNew ? paint("green", "  (new)") : ""}`);
console.log(`  ${pad("title")}${live.cfg.title}\n`);
console.log(`  ${pad("setup")}${paint("cyan", `${url}setup`)}`);
console.log(`  ${pad("booth")}${paint("cyan", url)}`);
console.log(`  ${pad("results")}${paint("cyan", `${url}results`)}`);
if (live.cfg.cards.length > 1) {
  console.log(paint("dim", "\n  one card per window"));
  for (const c of live.cfg.cards) console.log(`  ${pad(c.id.length < 9 ? c.id : c.id.slice(0, 8))}${paint("cyan", `${url}?card=${c.id}`)}`);
}
console.log(`\n  ${pad("folder")}${paint("dim", folder)}`);
console.log(paint("dim", `  ${pad("")}booth.toml, ${entriesName(live.cfg)}`) + "\n");

// A person at a terminal gets the setup page; test runs (no terminal) open nothing.
if (process.stdout.isTTY) {
  const page = `${url}setup`;
  const chrome = process.env.CHROME ?? (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "google-chrome");
  const child = spawn(chrome, [page], { stdio: "ignore", detached: true });
  child.on("error", () => console.log(`  open ${page} in Google Chrome\n`));
  child.unref();
}
