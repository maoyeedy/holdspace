// End-to-end check of the kiosk flow with a fake SpeechRecognition (no mic needed).
// bun run e2e  -- starts its own server on a temp data dir, drives Google Chrome via Playwright.
import { chromium } from "playwright";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = "8799";
const dataDir = await mkdtemp(join(tmpdir(), "booth-e2e-"));
const server = Bun.spawn(["bun", join(import.meta.dir, "../src/server.ts")], { env: { ...Bun.env, PORT, DATA_DIR: dataDir }, stdout: "ignore" });
await Bun.sleep(800);
const want = { warm: "make it swim backwards", cloud: "let me ride the coaster" };
let failed = false;
for (const mode of ["warm", "cloud"] as const) {
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
await page.addInitScript((mode) => {
  const R = (t, f) => Object.assign([{ transcript: t }], { isFinal: f });
  class Warm {
    // one long session: chatter before the key, words while held, chatter after
    static async available() { return "available"; }
    start() { this.onstart?.(); const res = [];
      const push = (t, f, at) => this._t.push(setTimeout(() => { res.push(R(t, f)); this.onresult?.({ resultIndex: res.length - 1, results: res }); }, at));
      this._t = [];
      push("someone chatting", true, 100);   // before hold at 300
      push("make it", true, 450);
      push("swim backwards", true, 700);     // released at 800, within tail
      push("I", true, 1000);                 // stray, within tail
      push("bystander noise", true, 2200);   // after tail
    }
    stop() { this.abort(); } abort() { this._t.forEach(clearTimeout); setTimeout(() => this.onend?.(), 10); }
  }
  class Cloud {
    start() { this.onstart?.(); this._t = [setTimeout(() => this.onresult?.({ resultIndex: 0, results: [R("let me ride", false)] }), 100)]; }
    stop() { this._t.forEach(clearTimeout); setTimeout(() => { this.onresult?.({ resultIndex: 0, results: [R("let me ride the coaster", true)] }); this.onend?.(); }, 50); }
    abort() { this._t.forEach(clearTimeout); setTimeout(() => this.onend?.(), 10); }
  }
  (window as any).SpeechRecognition = mode === "warm" ? Warm : Cloud;
}, mode);
await page.goto(`http://localhost:${PORT}/`);
await page.waitForTimeout(200);
await page.keyboard.press(mode === "warm" ? "1" : "2");
await page.waitForTimeout(300);
await page.keyboard.down("Space");
await page.waitForTimeout(500);
await page.keyboard.up("Space");
await page.keyboard.press("Enter"); // pressed immediately: must wait for the tail
await page.waitForTimeout(2500);
await browser.close();
}
const entries = (await Bun.file(join(dataDir, "2026-12-11-demo-day.jsonl")).text().catch(() => "")).split("\n").filter(Boolean).map((l) => JSON.parse(l).text);
for (const [mode, text] of Object.entries(want)) {
  const ok = entries.includes(text);
  failed ||= !ok;
  console.log(ok ? "ok  " : "FAIL", mode, JSON.stringify(text));
}
if (entries.length !== 2) { failed = true; console.log("FAIL entries", entries); }
server.kill();
process.exit(failed ? 1 : 0);
