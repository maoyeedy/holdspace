import { expect, test as base } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export { expect };

const ROOT = resolve(import.meta.dirname, "..");

export interface Booth {
  dir: string;
  url: string;
  config(): Promise<BoothConfigResponse>;
  entries(): Promise<BoothEntryResponse[]>;
  putConfig(body: unknown): Promise<Response>;
  postFeedback(body: unknown): Promise<Response>;
}

async function unusedPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((ok, fail) => {
    probe.once("error", fail);
    probe.listen(0, "localhost", () => ok());
  });
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("no local test port");
  const port = address.port;
  await new Promise<void>((ok, fail) => probe.close((err) => (err ? fail(err) : ok())));
  return port;
}

async function waitReady(child: ChildProcess, url: string, output: () => string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`server exited before ready\n${output()}`);
    try {
      const res = await fetch(`${url}/api/config`);
      if (res.ok) return;
    } catch {
      // The listener may not have started yet.
    }
    await delay(50);
  }
  throw new Error(`server did not become ready\n${output()}`);
}

async function startBooth(): Promise<{ booth: Booth; close(): Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "holdspace-playwright-"));
  const port = await unusedPort();
  const url = `http://localhost:${port}`;
  const env: Record<string, string | undefined> = { ...process.env, PORT: String(port), NO_COLOR: "1" };
  delete env.FORCE_COLOR; // Playwright injects it; Node would warn about the conflicting NO_COLOR.
  const child = spawn("node", [join(ROOT, "src/server.js"), dir], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (chunk) => (log += String(chunk)));
  child.stderr.on("data", (chunk) => (log += String(chunk)));
  const output = () => log;
  const api = (path: string, init?: RequestInit) => fetch(new URL(path, url), init);
  const booth: Booth = {
    dir,
    url,
    async config() {
      const res = await api("/api/config");
      if (!res.ok) throw new Error(`config GET ${res.status}`);
      return (await res.json()) as BoothConfigResponse;
    },
    async entries() {
      const res = await api("/api/entries");
      if (!res.ok) throw new Error(`entries GET ${res.status}`);
      return (await res.json()) as BoothEntryResponse[];
    },
    putConfig(body) {
      return api("/api/config", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    postFeedback(body) {
      return api("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    },
  };
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((ok) => child.once("exit", () => ok()));
      child.kill();
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  };
  try {
    await waitReady(child, url, output);
    return { booth, close };
  } catch (err) {
    await close();
    throw err;
  }
}

export const test = base.extend<{ booth: Booth }>({
  booth: async ({}, use) => {
    const { booth, close } = await startBooth();
    try {
      await use(booth);
    } finally {
      await close();
    }
  },
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.stack ?? err.message));
    await use(page);
    expect(errors, "uncaught browser errors").toEqual([]);
  },
});

export async function storedEntries(booth: Booth): Promise<BoothEntryResponse[]> {
  const text = await readFile(join(booth.dir, "answers.jsonl"), "utf8").catch(() => "");
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as BoothEntryResponse);
}
