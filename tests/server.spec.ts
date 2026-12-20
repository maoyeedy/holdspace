import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parse } from "smol-toml";
import { expect, storedEntries, test } from "./fixtures";

const ROOT = resolve(import.meta.dirname, "..");

/** A free port, released immediately (the same probe the fixtures use). */
async function freePort(): Promise<number> {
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

interface RawResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/** A raw HTTP request over a socket: full control of the Host header, including none at all. */
function rawRequest(port: number, request: string | Buffer[]): Promise<RawResponse> {
  return new Promise((ok, fail) => {
    const sock = new Socket();
    let data = "";
    sock.connect(port, "localhost", () => {
      if (typeof request === "string") {
        sock.write(request);
        return;
      }
      const chunks = request;
      let i = 0;
      const writeNext = () => {
        const chunk = chunks[i++];
        if (!chunk) {
          sock.end();
          return;
        }
        sock.write(chunk, () => setTimeout(writeNext, 10));
      };
      writeNext();
    });
    sock.on("data", (chunk) => (data += String(chunk)));
    sock.on("end", () => {
      const [head, ...rest] = data.split("\r\n\r\n");
      const lines = head.split("\r\n");
      const headers: Record<string, string> = {};
      for (const line of lines.slice(1)) {
        const i = line.indexOf(":");
        if (i > 0) headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
      }
      ok({ status: Number(lines[0].split(" ")[1]), headers, body: rest.join("\r\n\r\n") });
    });
    sock.on("error", fail);
  });
}

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

/** Playwright workers inject FORCE_COLOR; do not let it add a Node warning to stderr assertions. */
function nodeEnv(port: string, extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env, ...extra, PORT: port, NO_COLOR: "1" };
  delete env.FORCE_COLOR;
  return env;
}

test("[server] config PUT writes only the card contract fields", async ({ booth }) => {
  const cfg = await booth.config();
  const res = await booth.putConfig({ title: cfg.title, cards: cfg.cards.map((card) => ({ ...card, unexpected: "do not store" })) });
  expect(res.status).toBe(200);
  const text = await readFile(join(booth.dir, "booth.toml"), "utf8");
  expect(text).not.toContain("unexpected");
  expect(text).not.toContain("do not store");
  expect(await booth.config()).toEqual(cfg);
});

test("[server] non-object config cards fail without changing the config", async ({ booth }) => {
  const configPath = join(booth.dir, "booth.toml");
  const before = await readFile(configPath, "utf8");
  for (const card of [null, 42, "card", []]) {
    const res = await booth.putConfig({ title: "Bad title", cards: [card] });
    expect(res.status, `card ${JSON.stringify(card)}`).toBe(400);
    expect(await readFile(configPath, "utf8")).toBe(before);
  }
});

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

test("[server] an interior blank entries line fails closed instead of being skipped", async ({ booth }) => {
  const dataFile = join(booth.dir, "answers.jsonl");
  const good = JSON.stringify({ ts: "2026-11-02T10:00:00.000Z", card: "worked", question: "q", text: "ok" });
  const text = `${good}\n\n${good}\n`;
  await writeFile(dataFile, text);
  const res = await fetch(`${booth.url}/api/entries`);
  expect(res.status).toBe(400);
  const body = (await res.json()) as { error: string };
  expect(body.error).toContain(dataFile);
  expect(body.error).toContain("line 2");
  expect(await readFile(dataFile, "utf8")).toBe(text);
});

test("[server] UTF-8 JSON bodies survive a chunk split inside a code point", async ({ booth }) => {
  const emoji = String.fromCodePoint(0x1f600);
  const text = `CJK ${String.fromCodePoint(0x4e2d, 0x6587)} and ${emoji}`;
  const body = Buffer.from(JSON.stringify({ card: null, question: "q", text }));
  const split = body.indexOf(Buffer.from(emoji)) + 1;
  const port = Number(new URL(booth.url).port);
  const head = Buffer.from(`POST /api/feedback HTTP/1.1\r\nHost: localhost:${port}\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`);
  const res = await rawRequest(port, [head, body.subarray(0, split), body.subarray(split)]);
  expect(res.status).toBe(200);
  const entries = await booth.entries();
  expect(entries).toHaveLength(1);
  expect(entries[0]?.text).toBe(text);
});

test("[server] declared JSON bodies over 1048576 bytes get 413 without writing", async ({ booth }) => {
  const cfg = await booth.config();
  const cases = [
    { path: "/api/feedback", method: "POST", body: JSON.stringify({ card: "worked", question: "q", text: "x".repeat(1048576) }) },
    { path: "/api/config", method: "PUT", body: JSON.stringify({ title: "x".repeat(1048576), cards: cfg.cards }) },
  ] as const;
  for (const c of cases) {
    const res = await fetch(`${booth.url}${c.path}`, {
      method: c.method,
      headers: { "content-type": "application/json" },
      body: c.body,
    });
    expect(res.status, c.path).toBe(413);
    expect(((await res.json()) as { error: string }).error).toContain("1048576");
  }
  expect(await storedEntries(booth)).toEqual([]);
  expect(await booth.config()).toEqual(cfg);
});

test("[server] a chunked JSON body over 1048576 bytes gets 413 without appending", async ({ booth }) => {
  const body = Buffer.from(JSON.stringify({ card: "worked", question: "q", text: "x".repeat(1048576) }));
  expect(body.length).toBeGreaterThan(1048576);
  const port = Number(new URL(booth.url).port);
  const head = Buffer.from(`POST /api/feedback HTTP/1.1\r\nHost: localhost:${port}\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n`);
  const res = await rawRequest(port, [head, Buffer.from(`${body.length.toString(16)}\r\n`), body, Buffer.from("\r\n0\r\n\r\n")]);
  expect(res.status).toBe(413);
  expect(res.body).toContain("1048576");
  expect(await storedEntries(booth)).toEqual([]);
});

test("[server] a JSON body at exactly 1048576 bytes is accepted", async ({ booth }) => {
  const base = JSON.stringify({ card: "worked", question: "q", text: "ok" });
  const body = base + " ".repeat(1048576 - Buffer.byteLength(base));
  expect(Buffer.byteLength(body)).toBe(1048576);
  const res = await fetch(`${booth.url}/api/feedback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  expect(res.status).toBe(200);
  expect(await storedEntries(booth)).toHaveLength(1);
});

test("[server] new answers stop at 16000 Unicode code points without truncation", async ({ booth }) => {
  const accepted = await booth.postFeedback({ card: "worked", question: "q", text: "x".repeat(16000) });
  expect(accepted.status).toBe(200);
  const rejected = await booth.postFeedback({ card: "worked", question: "q", text: "x".repeat(16001) });
  expect(rejected.status).toBe(400);
  expect(await rejected.json()).toEqual({ error: "text exceeds the 16000-character limit" });
  const entries = await storedEntries(booth);
  expect(entries).toHaveLength(1);
  expect(entries[0]?.text).toBe("x".repeat(16000));
});

test("[server] an invalid PORT stops the start with one actionable line and no stack trace", async () => {
  for (const port of ["abc", "0", "65536", "12.5", "-1", ""]) {
    const dir = await mkdtemp(join(tmpdir(), "holdspace-port-"));
    const child = spawn("node", [join(ROOT, "src/server.js"), dir], {
      env: nodeEnv(port),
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

test("[server] only loopback Host values with the actual port are served; a rebinding Host is a 403 before any route", async ({ booth }) => {
  const port = Number(new URL(booth.url).port);
  const get = (host: string | null) =>
    rawRequest(port, host === null ? "GET /api/config HTTP/1.0\r\nConnection: close\r\n\r\n" : `GET /api/config HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
  for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, `LOCALHOST:${port}`]) {
    const res = await get(host);
    expect(res.status, `Host: ${host}`).toBe(200);
  }
  for (const host of ["evil.example", `evil.example:${port}`, `localhost:${port + 1}`, "localhost"]) {
    const res = await get(host);
    expect(res.status, `Host: ${host}`).toBe(403);
    // The rejection carries the security headers like every other response.
    expect(res.headers["x-content-type-options"], `Host: ${host}`).toBe("nosniff");
    expect(res.headers["x-frame-options"], `Host: ${host}`).toBe("DENY");
  }
  const missing = await get(null);
  expect(missing.status).toBe(403);
});

test("[server] API mutations require an application/json media type (parameters allowed) and refuse text/plain before the body is read", async ({ booth }) => {
  // A text/plain simple request is the cross-site shape: it must never reach the body.
  const csrf = await fetch(`${booth.url}/api/feedback`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: JSON.stringify({ card: "worked", question: "q", text: "cross-site words" }),
  });
  expect(csrf.status).toBe(415);
  expect(await storedEntries(booth)).toEqual([]); // nothing was appended

  const cfg = await booth.config();
  const put = await fetch(`${booth.url}/api/config`, {
    method: "PUT",
    headers: { "content-type": "text/plain" },
    body: JSON.stringify({ title: "Cross-site title", cards: cfg.cards }),
  });
  expect(put.status).toBe(415);
  expect((await booth.config()).title).toBe(cfg.title); // the config is unchanged

  // A JSON media type with parameters is still accepted.
  const ok = await fetch(`${booth.url}/api/feedback`, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ card: "worked", question: "q", text: "hello" }),
  });
  expect(ok.status).toBe(200);
  expect(await storedEntries(booth)).toHaveLength(1);
});

test("[server] every response carries nosniff, no-referrer and anti-framing headers with a self-contained CSP", async ({ booth }) => {
  for (const path of ["/", "/setup", "/selftest.html", "/api/config", "/api/entries", "/api/export.csv", "/nope"]) {
    const res = await fetch(`${booth.url}${path}`);
    expect(res.headers.get("x-content-type-options"), path).toBe("nosniff");
    expect(res.headers.get("referrer-policy"), path).toBe("no-referrer");
    expect(res.headers.get("x-frame-options"), path).toBe("DENY");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp, path).toContain("default-src 'self'");
    expect(csp, path).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp, path).toContain("frame-ancestors 'none'");
  }
});

test("[server] pages run under the CSP: external scripts, the self-test inline style, self-hosted fonts and sample audio all work", async ({ page, booth }) => {
  const res = await page.goto(`${booth.url}/selftest.html`);
  if (!res) throw new Error("no response");
  expect(res.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  // The module script ran: it renders the browser check from /api/config.
  await expect(page.locator("#api")).toContainText("Google Chrome");
  // The inline <style> block of selftest.html still applies.
  const display = await page.evaluate(() => {
    const dl = document.querySelector("dl");
    return dl ? getComputedStyle(dl).display : "missing";
  });
  expect(display).toBe("grid");
  // The self-hosted Onest font loads.
  const onest = await page.evaluate(() => document.fonts.ready.then(() => document.fonts.check('16px "Onest"')));
  expect(onest).toBe(true);
  // The sample audio is fetchable same-origin.
  const audio = await page.evaluate(async () => (await fetch("sample.wav")).status);
  expect(audio).toBe(200);
});

test("[server] a known API path with the wrong method is a 405 with Allow, not a static 404 or a successful read", async ({ booth }) => {
  const cases = [
    { path: "/api/config", method: "POST", allow: "GET, PUT" },
    { path: "/api/config", method: "DELETE", allow: "GET, PUT" },
    { path: "/api/entries", method: "POST", allow: "GET" },
    { path: "/api/entries", method: "PUT", allow: "GET" },
    { path: "/api/export.csv", method: "POST", allow: "GET" },
    { path: "/api/feedback", method: "GET", allow: "POST" },
    { path: "/api/setup", method: "POST", allow: "GET" },
  ] as const;
  for (const c of cases) {
    const res = await fetch(`${booth.url}${c.path}`, { method: c.method });
    expect(res.status, `${c.method} ${c.path}`).toBe(405);
    expect(res.headers.get("allow"), `${c.method} ${c.path} Allow`).toBe(c.allow);
  }
  // A wrong-method read leaks nothing.
  await booth.postFeedback({ card: "worked", text: "secret answer" });
  const res = await fetch(`${booth.url}/api/entries`, { method: "POST" });
  expect(res.status).toBe(405);
  expect(await res.text()).not.toContain("secret answer");
});

test("[server] malformed and non-object JSON bodies get 400 JSON errors without writing", async ({ booth }) => {
  const cfg = await booth.config();
  const routes = [
    { path: "/api/feedback", method: "POST" },
    { path: "/api/config", method: "PUT" },
  ] as const;
  for (const r of routes) {
    const malformed = await fetch(`${booth.url}${r.path}`, {
      method: r.method,
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(malformed.status, `${r.method} ${r.path} malformed`).toBe(400);
    expect(((await malformed.json()) as { error: string }).error).toMatch(/JSON/i);
    for (const body of ["42", '"text"', "[1,2]", "null"]) {
      const res = await fetch(`${booth.url}${r.path}`, {
        method: r.method,
        headers: { "content-type": "application/json" },
        body,
      });
      expect(res.status, `${r.method} ${r.path} body ${body}`).toBe(400);
      expect(((await res.json()) as { error: string }).error).toMatch(/JSON/i);
    }
  }
  // Neither route wrote anything.
  expect(await storedEntries(booth)).toEqual([]);
  expect((await booth.config()).title).toBe(cfg.title);
});

test("[server] an empty HOLDSPACE_HOME falls back to the default home instead of the cwd", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "holdspace-cwd-"));
  const appdata = await mkdtemp(join(tmpdir(), "holdspace-appdata-"));
  const homeDir = await mkdtemp(join(tmpdir(), "holdspace-home-"));
  const port = await freePort();
  const env = nodeEnv(String(port), { HOLDSPACE_HOME: "", APPDATA: appdata, HOME: homeDir });
  delete env.XDG_CONFIG_HOME;
  // dataHome: win32 -> %APPDATA%/holdspace, macOS -> ~/Library/Application Support/holdspace,
  // elsewhere -> $XDG_CONFIG_HOME or ~/.config, plus /holdspace.
  const expectedHome =
    process.platform === "win32" ? join(appdata, "holdspace") : process.platform === "darwin" ? join(homeDir, "Library", "Application Support", "holdspace") : join(homeDir, ".config", "holdspace");
  const expected = join(expectedHome, "empty-home-event", "booth.toml");
  const child = spawn("node", [join(ROOT, "src/server.js"), "Empty Home Event"], {
    env,
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (chunk) => (out += String(chunk)));
  child.stderr.on("data", (chunk) => (out += String(chunk)));
  let found = false;
  for (let attempt = 0; attempt < 100 && !found; attempt++) {
    found = await exists(expected);
    if (!found) await delay(50);
  }
  const exited = new Promise<void>((ok) => child.once("exit", () => ok()));
  child.kill();
  await exited;
  expect(found, `event created under the default home\n${out}`).toBe(true);
  expect(await exists(join(cwd, "empty-home-event"))).toBe(false); // never the cwd
  await rm(cwd, { recursive: true, force: true });
  await rm(appdata, { recursive: true, force: true });
  await rm(homeDir, { recursive: true, force: true });
});

test("[server] a busy port suggests a valid alternative port, never 65536", async () => {
  // The blocker binds the same "localhost" address the server itself listens on, so the
  // server's listen() is guaranteed to fail with EADDRINUSE.
  const blocker = createServer();
  await new Promise<void>((ok, fail) => {
    blocker.once("error", fail);
    blocker.listen(65535, "localhost", () => ok());
  });
  try {
    const dir = await mkdtemp(join(tmpdir(), "holdspace-busy-"));
    const child = spawn("node", [join(ROOT, "src/server.js"), dir], {
      env: nodeEnv("65535"),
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
    expect(result, "server should exit 1 on a busy port").toBe(1);
    const lines = err
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("Port 65535 is in use");
    expect(lines[0]).toContain("PORT=65534");
    expect(err).not.toContain("65536");
    expect(err).not.toMatch(/^\s+at /m);
  } finally {
    await new Promise<void>((ok) => blocker.close(() => ok()));
  }
});

test("[server] a non-EADDRINUSE listen error prints one actionable line without a stack", async () => {
  const cases = [
    { code: "EFAKE", message: "listen EFAKE: simulated listen failure", text: "Cannot listen on port" },
    { code: "EACCES", message: "listen EACCES: permission denied", text: "privileged" },
  ];
  for (const c of cases) {
    const dir = await mkdtemp(join(tmpdir(), "holdspace-listenerr-"));
    // Preload a patch that makes the server's listen() fail with a non-EADDRINUSE error.
    const patch = join(dir, "patch.mjs");
    await writeFile(
      patch,
      `import net from "node:net";
net.Server.prototype.listen = function () {
  const self = this;
  process.nextTick(() => {
    const err = new Error(${JSON.stringify(c.message)});
    err.code = ${JSON.stringify(c.code)};
    self.emit("error", err);
  });
  return this;
};
`,
    );
    const child = spawn("node", ["--import", pathToFileURL(patch).href, join(ROOT, "src/server.js"), dir], {
      env: nodeEnv(String(await freePort())),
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
    expect(result, `${c.code} should exit 1`).toBe(1);
    const lines = err
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    expect(lines, `${c.code} stderr`).toHaveLength(1);
    expect(lines[0]).toContain(c.text);
    expect(err).not.toMatch(/^\s+at /m);
  }
});

test("[server] an entries line with invalid fields fails closed with the file path and line number", async ({ booth }) => {
  const dataFile = join(booth.dir, "answers.jsonl");
  const good = { ts: "2026-11-02T10:00:00.000Z", card: "worked", question: "q", text: "ok" };
  const badEntries = [
    { ...good, ts: 42 },
    { ...good, ts: "" },
    { ...good, ts: "not-a-date" },
    { ts: good.ts, card: "worked", question: "q" },
    { ...good, text: 42 },
    { ...good, text: "" },
    { ...good, card: 42 },
    { ...good, question: 42 },
    { ...good, unsent: "yes" },
    { ...good, game: 42 },
  ];
  for (const [i, bad] of badEntries.entries()) {
    const text = `${JSON.stringify(good)}\n${JSON.stringify(bad)}\n`;
    await writeFile(dataFile, text);
    const res = await fetch(`${booth.url}/api/entries`);
    expect(res.status, `bad entry ${i}`).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain(dataFile);
    expect(body.error).toContain("line 2");
    // A failed read never rewrites or deletes answers.
    expect(await readFile(dataFile, "utf8")).toBe(text);
  }
});

test("[server] legacy entries without card or question fields still read", async ({ booth }) => {
  const dataFile = join(booth.dir, "answers.jsonl");
  const legacy = [
    { ts: "2026-11-02T10:00:00.000Z", text: "old words", game: "worked" },
    { ts: "2026-11-02T10:01:00.000Z", text: "older words", card: null, question: "q" },
    { ts: "2026-11-02T10:02:00.000Z", card: "worked", question: "q", text: "new words", unsent: true },
  ];
  await writeFile(dataFile, legacy.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const res = await fetch(`${booth.url}/api/entries`);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual(legacy);
});
