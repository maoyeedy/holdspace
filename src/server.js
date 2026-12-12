#!/usr/bin/env node
// @ts-check
import { spawn } from "node:child_process";
import { appendFile, constants, copyFile, mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { dataHome, parseConfig, resolveBooth, toCsv, toEntry, toToml, uniqueSlug } from "./lib.js";

/** @typedef {import("./lib.js").Entry} Entry */
/** @typedef {import("./lib.js").Config} Config */

const ROOT = join(import.meta.dirname, "..");
const EXAMPLE = join(ROOT, "booth.example.toml");
// holdspace            events in the per-user folder; the setup page opens
// holdspace <folder>   one event folder (its booth.toml, created if new); --open opens the booth
// holdspace <file.toml>
const argv = process.argv.slice(2);
const open = argv.includes("--open");
const first = argv.find((a) => a !== "--open");
const arg = first === undefined ? undefined : resolve(first);
const exists = (/** @type {string} */ p) => stat(p).then(() => true, () => false);
// With no folder, every event is a folder in HOME, and state.json names the one on the booth.
const HOME = arg === undefined ? normalize(process.env.HOLDSPACE_HOME ?? dataHome(process.platform, process.env, homedir())) : null;

/** The event on the booth: its config file, its config, its entries file. */
const live = { config: "", dataFile: "", /** @type {Config} */ cfg: parseConfig("") };

/** @param {string} config */
async function load(config) {
  const cfg = parseConfig(await readFile(config, "utf8"));
  const dir = join(config, "..");
  Object.assign(live, { config, cfg, dataFile: join(dir, `${cfg.event}.jsonl`) });
}

/** @returns {Promise<{ event: string, title: string }[]>} the events in HOME */
async function listEvents() {
  if (!HOME) return [];
  const dirs = await readdir(HOME, { withFileTypes: true }).catch(() => []);
  const out = [];
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const text = await readFile(join(HOME, d.name, "booth.toml"), "utf8").catch(() => null);
    if (text !== null) out.push({ event: d.name, title: parseConfig(text).title });
  }
  return out;
}

/** Puts an event from HOME on the booth and remembers it for the next start. @param {string} event */
async function switchTo(event) {
  if (!HOME) throw new Error("no event folder");
  await load(join(HOME, event, "booth.toml"));
  await writeFile(join(HOME, "state.json"), JSON.stringify({ current: event }) + "\n");
}

if (HOME) {
  await mkdir(HOME, { recursive: true });
  const state = JSON.parse(await readFile(join(HOME, "state.json"), "utf8").catch(() => "{}"));
  const events = (await listEvents()).map((e) => e.event);
  if (events.length === 0) {
    // First run: the example event, so the booth works before anything is edited.
    const event = parseConfig(await readFile(EXAMPLE, "utf8")).event;
    await mkdir(join(HOME, event), { recursive: true });
    await copyFile(EXAMPLE, join(HOME, event, "booth.toml"), constants.COPYFILE_EXCL);
    events.push(event);
  }
  await switchTo(events.includes(state.current) ? state.current : events[0]);
} else if (arg !== undefined) {
  // Anything not named *.toml is an event folder, created if new; a missing .toml file is a typo.
  const isDir = (await stat(arg).catch(() => null))?.isDirectory() === true || !arg.endsWith(".toml");
  const config = normalize(resolveBooth(arg, isDir).config);
  if (!(await exists(config))) {
    if (!isDir) {
      console.error(`no booth config at ${config}`);
      process.exit(1);
    }
    await mkdir(arg, { recursive: true });
    await copyFile(EXAMPLE, config, constants.COPYFILE_EXCL);
    console.log(`created ${config} from the example\n`);
  }
  await load(config);
}
const port = Number(process.env.PORT ?? 8787);

/** @returns {Promise<Entry[]>} */
async function readEntries(dataFile = live.dataFile) {
  const text = await readFile(dataFile, "utf8").catch(() => "");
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

/** Where an answer goes: the event the kiosk showed, even after the setup page switched away.
 *  @param {unknown} event @returns {Promise<{ cfg: Config, dataFile: string }>} */
async function eventFor(event) {
  if (!HOME || event === live.cfg.event || typeof event !== "string") return live;
  for (const d of await readdir(HOME, { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory()) continue;
    const text = await readFile(join(HOME, d.name, "booth.toml"), "utf8").catch(() => null);
    const cfg = text === null ? null : parseConfig(text);
    if (cfg?.event === event) return { cfg, dataFile: join(HOME, d.name, `${cfg.event}.jsonl`) };
  }
  return live; // unknown event: keep the words in the live one rather than lose them
}

/** What the setup page shows: the live config, where it is, and the other events. */
async function setupState() {
  return { cfg: live.cfg, config: live.config, dataFile: live.dataFile, entries: (await readEntries()).length, events: HOME ? await listEvents() : null };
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
        .writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${live.cfg.event}.csv"` })
        .end(toCsv(await readEntries()));
    }
    if (path === "/api/feedback" && method === "POST") {
      const body = await readJson(req);
      const target = await eventFor(body?.event);
      const entry = toEntry(body, target.cfg, new Date());
      if (typeof entry === "string") return json(400, { error: entry });
      await appendFile(target.dataFile, JSON.stringify(entry) + "\n");
      return json(200, { ok: true });
    }
    if (path === "/api/setup") return json(200, await setupState());
    if (path === "/api/config" && method === "PUT") {
      // The setup page edits title, question and games; the event name and language stay.
      const b = (await readJson(req)) ?? {};
      // A new game gets its id once, from its name; the id stays when the name changes (entries use it).
      // Ids already in the entries stay taken, so a new game never inherits a removed game's answers.
      /** @type {string[]} */
      const ids = [...(b.games ?? []).map((/** @type {any} */ g) => g.id).filter(Boolean), ...live.cfg.games.map((g) => g.id), ...(await readEntries()).map((e) => e.game ?? "")];
      const games = (b.games ?? []).map((/** @type {any} */ g) => {
        if (g.id) return g;
        const id = uniqueSlug(String(g.name ?? ""), ids, "game");
        ids.push(id);
        return { ...g, id };
      });
      const text = toToml({ ...live.cfg, title: b.title, question: b.question, games });
      parseConfig(text); // throws on a bad game: nothing is written
      await writeConfig(live.config, text);
      await load(live.config);
      return json(200, await setupState());
    }
    if (path === "/api/events" && method === "POST" && HOME) {
      const title = String((await readJson(req))?.title ?? "").trim() || "New event";
      const taken = (await readdir(HOME, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
      const event = uniqueSlug(title, taken, "event");
      await mkdir(join(HOME, event));
      await writeFile(join(HOME, event, "booth.toml"), toToml({ ...parseConfig(""), title, event, games: [] }), { flag: "wx" });
      await switchTo(event);
      return json(200, await setupState());
    }
    if (path === "/api/current" && method === "POST" && HOME) {
      const event = String((await readJson(req))?.event ?? "");
      if (!(await listEvents()).some((e) => e.event === event)) return json(404, { error: `no event "${event}"` });
      await switchTo(event);
      return json(200, await setupState());
    }
    const name = path === "/" ? "index.html" : path === "/setup" ? "setup.html" : decodeURIComponent(path.slice(1));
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

// Startup banner: the pages first, then the files, then the per-game links.
console.log(`setup    ${url}setup`);
console.log(`booth    ${url}`);
console.log(`results  ${url}results.html`);
console.log(`\nconfig   ${live.config}`);
console.log(`saving   ${live.dataFile}`);
if (live.cfg.games.length > 1) {
  const w = Math.max(...live.cfg.games.map((g) => g.id.length));
  console.log("\none game per window:");
  for (const g of live.cfg.games) console.log(`  ${g.id.padEnd(w)}  ${url}?game=${g.id}`);
}

// No folder: open the setup page (only for a person at a terminal, not for test runs).
// A folder with --open: the booth in a Chrome incognito window.
const page = HOME ? (process.stdout.isTTY ? `${url}setup` : null) : open ? url : null;
if (page) {
  const chrome = process.env.CHROME ?? (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "google-chrome");
  const child = spawn(chrome, HOME ? [page] : ["--incognito", page], { stdio: "ignore", detached: true });
  child.on("error", () => console.log(`\nopen ${page} in Google Chrome`));
  child.unref();
}
