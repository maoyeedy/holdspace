import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { type Entry, parseConfig, toCsv, toEntry } from "./lib";

const ROOT = join(import.meta.dir, "..");
const configPath = Bun.argv[2] ?? join(ROOT, "booth.toml");
const cfg = parseConfig(await Bun.file(configPath).text());
const dataDir = Bun.env.DATA_DIR ?? join(ROOT, "data");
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
console.log(`booth:    ${server.url}`);
console.log(`selftest: ${server.url}selftest.html`);
console.log(`results:  ${server.url}results.html`);
console.log(`saving:   ${dataFile}`);
if (cfg.games.length > 1) {
  const w = Math.max(...cfg.games.map((g) => g.id.length));
  console.log("\none game per kiosk (?game=<id> or ?game=<index>):");
  for (const g of cfg.games) console.log(`  ${g.id.padEnd(w)}  ${server.url}?game=${g.id}`);
}
