// Starts src/server.js for the standalone Chrome scripts (speech-check, ptt-check, shots) on a
// dynamic port: no fixed PORT to collide with another run, readiness is a GET /api/config poll
// instead of a fixed sleep, an early server exit fails with the server's own output, and close()
// always kills the server and removes a helper-created event dir.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const ROOT = resolve(import.meta.dir, "..");

export interface Booth {
  /** Base URL of the running server, http://localhost:<port>. */
  url: string;
  /** The dynamic port the server listens on. */
  port: number;
  /** The event dir the server serves. */
  dir: string;
  /** Kills the server (waiting for its exit) and removes a helper-created event dir. Safe to call twice. */
  close(): Promise<void>;
}

/** A port nothing listens on right now. The server can still lose the race to it; then it exits
 * with its own "Port ... is in use" line, which startBooth reports instead of hiding. */
async function unusedPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((ok, fail) => {
    probe.once("error", fail);
    probe.listen(0, "localhost", () => ok());
  });
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("no local port to probe");
  const port = address.port;
  await new Promise<void>((ok, fail) => probe.close((err) => (err ? fail(err) : ok())));
  return port;
}

/** Starts the booth server a script drives the browser against. With no options it creates a fresh
 * temp event dir and removes it on close(); pass dir to serve a prepared event folder, which the
 * caller keeps. On a startup failure the server is killed and a helper-created dir is removed. */
export async function startBooth(options: { dir?: string } = {}): Promise<Booth> {
  const own = options.dir === undefined;
  const dir = options.dir ?? (await mkdtemp(join(tmpdir(), "holdspace-booth-")));
  const port = await unusedPort();
  const url = `http://localhost:${port}`;
  const child = spawn("node", [join(ROOT, "src/server.js"), dir], {
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (chunk) => (log += String(chunk)));
  child.stderr.on("data", (chunk) => (log += String(chunk)));
  const exited = new Promise<void>((ok) => child.once("exit", () => ok()));
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await exited;
    }
    if (own) await rm(dir, { recursive: true, force: true });
  };
  try {
    let ready = false;
    for (let attempt = 0; attempt < 200 && !ready; attempt++) {
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`server exited before ready on ${url}\n${log.trim()}`);
      try {
        if ((await fetch(`${url}/api/config`)).ok) ready = true;
      } catch {
        // The listener may not have started yet.
      }
      if (!ready) await delay(50);
    }
    if (!ready) throw new Error(`server did not become ready on ${url}\n${log.trim()}`);
  } catch (err) {
    await close();
    throw err;
  }
  return { url, port, dir, close };
}
