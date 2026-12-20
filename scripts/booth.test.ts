// Focused tests for the script server helper (scripts/booth.ts): dynamic ports, /api/config
// readiness, early-exit reporting with the server's stderr, and kill/cleanup on close().
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startBooth } from "./booth";

test("serves /api/config as soon as it starts, two booths at once on different ports", async () => {
  const a = await startBooth();
  const b = await startBooth();
  try {
    expect(a.port).not.toBe(b.port);
    expect(a.url).toBe(`http://localhost:${a.port}`);
    for (const booth of [a, b]) {
      // No sleep: startBooth has already waited for /api/config.
      const res = await fetch(`${booth.url}/api/config`);
      expect(res.status).toBe(200);
      const cfg = (await res.json()) as { cards: unknown[] };
      expect(Array.isArray(cfg.cards)).toBe(true);
    }
  } finally {
    await a.close();
    await b.close();
  }
}, 15000);

test("close() kills the server and removes a helper-created event dir", async () => {
  const booth = await startBooth();
  const dir = booth.dir;
  expect(existsSync(dir)).toBe(true);
  await booth.close();
  expect(existsSync(dir)).toBe(false);
  await expect(fetch(`${booth.url}/api/config`)).rejects.toThrow();
}, 15000);

test("serves a prepared event dir and leaves it in place on close()", async () => {
  const dir = await mkdtemp(join(tmpdir(), "holdspace-booth-test-"));
  try {
    const booth = await startBooth({ dir });
    try {
      expect(booth.dir).toBe(dir);
      expect((await fetch(`${booth.url}/api/config`)).status).toBe(200);
    } finally {
      await booth.close();
    }
    // The caller's dir stays; the server copied the example config into the empty folder.
    expect(existsSync(dir)).toBe(true);
    expect(existsSync(join(dir, "booth.toml"))).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 15000);

test("an early server exit fails with the server's own stderr", async () => {
  const dir = await mkdtemp(join(tmpdir(), "holdspace-booth-test-"));
  try {
    // A broken booth.toml: the server prints the path and the parse error, then exits 1.
    await writeFile(join(dir, "booth.toml"), "not = [valid");
    await expect(startBooth({ dir })).rejects.toThrow(/booth\.toml/);
    // A caller-provided dir is kept even when startup fails.
    expect(existsSync(dir)).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 15000);
