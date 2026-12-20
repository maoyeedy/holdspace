import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parse } from "smol-toml";
import { expect, test } from "./fixtures";

const ROOT = resolve(import.meta.dirname, "..");

test("[server] concurrent config PUTs stay serialized: distinct ids, original .bak, no tmp left", async ({ booth }) => {
  const configPath = join(booth.dir, "booth.toml");
  const original = await readFile(configPath, "utf8");
  const cfg = await booth.config();
  // A large entries file keeps each PUT inside readEntries long enough that two PUTs fired
  // together overlap inside the server on unfixed code.
  const line = JSON.stringify({ ts: "2026-11-02T10:00:00.000Z", card: null, question: "q", text: "x".repeat(200) });
  await writeFile(join(booth.dir, "answers.jsonl"), (line + "\n").repeat(20000));
  // Two setup saves of the same new card: a new card never reuses an id already used.
  const body = { title: cfg.title, cards: [...cfg.cards, { name: "Zeta", question: "What now?" }] };
  const [resA, resB] = await Promise.all([booth.putConfig(body), booth.putConfig(body)]);
  expect(resA.status).toBe(200);
  expect(resB.status).toBe(200);
  const bodies = (await Promise.all([resA.json(), resB.json()])) as BoothSetupResponse[];
  const zetaIds = bodies.map((b) => b.cfg.cards.find((c) => c.name === "Zeta")?.id).sort();
  expect(zetaIds).toEqual(["zeta", "zeta-2"]);
  // The last save sees the first save's card and mints the next id; the file stays parseable.
  const raw = parse(await readFile(configPath, "utf8")) as { card?: { id: string }[] };
  expect((raw.card ?? []).map((c) => c.id)).toEqual([...cfg.cards.map((c) => c.id), "zeta-2"]);
  // The first edit of the run backed up the original bytes; no temp file is left behind.
  expect(await readFile(configPath + ".bak", "utf8")).toBe(original);
  const tmpLeft = await stat(join(booth.dir, "booth.toml.tmp")).then(
    () => true,
    () => false,
  );
  expect(tmpLeft).toBe(false);
});

test("[server] a malformed or non-object entries line fails closed with the file path and 1-based line number", async ({ booth }) => {
  const dataFile = join(booth.dir, "answers.jsonl");
  const good = JSON.stringify({ ts: "2026-11-02T10:00:00.000Z", card: "worked", question: "q", text: "ok" });
  for (const bad of ["{not json", "42", '"text"', "null", "[1,2]"]) {
    const text = `${good}\n${bad}\n${good}\n`;
    await writeFile(dataFile, text);
    const res = await fetch(`${booth.url}/api/entries`);
    expect(res.status, `bad line ${JSON.stringify(bad)}`).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain(dataFile);
    expect(body.error).toContain("line 2");
    // A failed read never rewrites or deletes answers.
    expect(await readFile(dataFile, "utf8")).toBe(text);
  }
});

test("[server] an invalid PORT stops the start with one actionable line and no stack trace", async () => {
  for (const port of ["abc", "0", "65536", "12.5", "-1", ""]) {
    const dir = await mkdtemp(join(tmpdir(), "holdspace-port-"));
    const child = spawn("node", [join(ROOT, "src/server.js"), dir], {
      env: { ...process.env, PORT: port, NO_COLOR: "1" },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let err = "";
    child.stderr.on("data", (chunk) => (err += String(chunk)));
    const exited = new Promise<number | null>((ok) => child.once("exit", (code) => ok(code)));
    const result = await Promise.race([exited, delay(5000).then(() => "timeout" as const)]);
    if (result === "timeout") {
      child.kill();
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
    expect(result, `PORT=${JSON.stringify(port)} should exit 1`).toBe(1);
    const lines = err
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    expect(lines, `PORT=${JSON.stringify(port)} stderr`).toHaveLength(1);
    expect(lines[0]).toContain("PORT");
    expect(err).not.toMatch(/^\s+at /m);
  }
});

test("[server] an entries read error is not mistaken for an empty answers file", async ({ booth }) => {
  const dataFile = join(booth.dir, "answers.jsonl");
  await rm(dataFile, { force: true });
  await mkdir(dataFile);
  const res = await fetch(`${booth.url}/api/entries`);
  expect(res.status).toBe(400);
  const body = (await res.json()) as { error: string };
  expect(body.error).toContain(dataFile);
});
