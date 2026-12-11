#!/usr/bin/env bun
import { appendFile, copyFile, mkdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, normalize, resolve } from "node:path";
import { type Entry, parseConfig, resolveBooth, toCsv, toEntry } from "./lib";

const ROOT = join(import.meta.dir, "..");
// bun start [folder | file.toml]: entries are saved next to the config, never in this repo.
const arg = Bun.argv[2] === undefined ? undefined : resolve(Bun.argv[2]);
// Anything not named *.toml is an event folder, created if new.
const isDir = arg !== undefined && ((await stat(arg).catch(() => null))?.isDirectory() === true || !arg.endsWith(".toml"));
const booth = resolveBooth(arg, isDir, { example: join(ROOT, "booth.example.toml"), tmp: join(tmpdir(), "booth-feedback-demo"), dataDir: Bun.env.DATA_DIR });
booth.config = normalize(booth.config);
const configFile = Bun.file(booth.config);
if (!(await configFile.exists())) {
  // A new event folder gets the example and starts right away; a missing .toml file is a typo.
  if (!isDir) {
    console.error(`no booth config at ${booth.config}`);
    process.exit(1);
  }
  await mkdir(arg!, { recursive: true });
  await copyFile(join(ROOT, "booth.example.toml"), booth.config);
  console.log(`created ${booth.config} from the example (edit it and restart to change games)\n`);
}
const cfg = parseConfig(await Bun.file(booth.config).text()); // fresh handle: the file may have just been copied
const dataDir = booth.dataDir;
const dataFile = join(dataDir, `${cfg.event}.jsonl`);
await mkdir(dataDir, { recursive: true });
const port = Number(Bun.env.PORT ?? 8787);

async function readEntries(): Promise<Entry[]> {
  const f = Bun.file(dataFile);
  if (!(await f.exists())) return [];
  return (await f.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

const server = Bun.serve({
  hostname: "localhost", // speech recognition needs a secure context; localhost is one
  port,
  routes: {
    "/api/config": () => Response.json(cfg),
    "/api/entries": async () => Response.json(await readEntries()),
    "/api/export.csv": async () =>
      new Response(toCsv(await readEntries()), {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${cfg.event}.csv"`,
        },
      }),
    "/api/feedback": {
      POST: async (req) => {
        const entry = toEntry(await req.json().catch(() => null), cfg, new Date());
        if (typeof entry === "string") return Response.json({ error: entry }, { status: 400 });
        await appendFile(dataFile, JSON.stringify(entry) + "\n");
        return Response.json({ ok: true });
      },
    },
  },
  async fetch(req) {
    const path = new URL(req.url).pathname;
    const name = path === "/" ? "index.html" : path.slice(1);
    if (name.includes("..")) return new Response("no", { status: 400 });
    const f = Bun.file(join(ROOT, "public", name));
    return (await f.exists()) ? new Response(f) : new Response("not found", { status: 404 });
  },
});

// Startup banner: booth first, aligned values; per-game links in their own block (only with a picker).
if (booth.demo) console.log("DEMO: feedback is NOT kept (temp folder). Real event: bun start <folder>\n");
console.log(`booth:    ${server.url}`);
console.log(`selftest: ${server.url}selftest.html`);
console.log(`results:  ${server.url}results.html`);
console.log(`config:   ${booth.config}`);
console.log(`saving:   ${dataFile}`);
if (cfg.games.length > 1) {
  const w = Math.max(...cfg.games.map((g) => g.id.length));
  console.log("\none game per kiosk (?game=<id> or ?game=<index>):");
  for (const g of cfg.games) console.log(`  ${g.id.padEnd(w)}  ${server.url}?game=${g.id}`);
}
