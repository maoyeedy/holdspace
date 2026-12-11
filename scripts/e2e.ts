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
const want = { warm: "make it swim backwards", growing: "first thought lands late second thought also late", cloud: "let me ride the coaster", click: "tap tap seal" };
const pinnedOk: string[] = [];
let failed = false;
for (const mode of ["warm", "growing", "cloud", "pinned", "click"] as const) {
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
      push("bystander noise", true, 3500);   // after the tail goes quiet (1.2 s after the stray "I")
    }
    stop() { this.abort(); } abort() { this._t.forEach(clearTimeout); setTimeout(() => this.onend?.(), 10); }
  }
  class Growing {
    // Firefox shape: the whole session is one result that grows and stays non-final
    static async available() { return "available"; }
    start() { this.onstart?.(); this._t = [];
      const say = (t, at) => this._t.push(setTimeout(() => this.onresult?.({ resultIndex: 0, results: [R(t, false)] }), at));
      say("first thought", 400);                         // hold 300..600
      say("first thought lands late", 1700);             // CPU model still catching up, 1.1 s after release
      say("first thought lands late second thought", 3500); // hold 3300..3700, after the tail
      say("first thought lands late second thought also late", 4800); // ENTER already pressed at release
    }
    stop() { this.abort(); } abort() { this._t.forEach(clearTimeout); setTimeout(() => this.onend?.(), 10); }
  }
  class Cloud {
    start() { this.onstart?.(); this._t = [setTimeout(() => this.onresult?.({ resultIndex: 0, results: [R("let me ride", false)] }), 100)]; }
    stop() { this._t.forEach(clearTimeout); setTimeout(() => { this.onresult?.({ resultIndex: 0, results: [R(mode === "click" ? "tap tap seal" : "let me ride the coaster", true)] }); this.onend?.(); }, 50); }
    abort() { this._t.forEach(clearTimeout); setTimeout(() => this.onend?.(), 10); }
  }
  (window as any).SpeechRecognition = mode === "warm" ? Warm : mode === "growing" ? Growing : Cloud;
}, mode);
if (mode === "click") {
  // mouse/touchpad only: click a card, press and hold the on-screen SPACE key, click ENTER
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForTimeout(300);
  await page.click(".card >> nth=0");
  await page.waitForTimeout(300);
  const box = (await page.locator("#k-talk").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(300);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/holding.png" });
  await page.mouse.move(box.x + box.width + 200, box.y - 100); // drift off the key while holding
  await page.mouse.up();
  await page.waitForTimeout(200);
  await page.click("#k-send");
  await page.waitForTimeout(400);
  await browser.close();
  continue;
}
if (mode === "pinned") {
  // pinned by index: no picker, no thanks screen; two sends in a row stay on the question
  await page.goto(`http://localhost:${PORT}/?game=2`);
  await page.waitForTimeout(300);
  for (let i = 0; i < 2; i++) {
    await page.keyboard.down("Space");
    await page.waitForTimeout(300);
    await page.keyboard.up("Space");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    pinnedOk.push(await page.evaluate(() => document.body.dataset.screen + "|" + document.getElementById("placeholder")!.textContent));
  }
  await browser.close();
  continue;
}
if (mode === "growing") {
  // two holds with a thinking pause: the second must not repeat the first
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForTimeout(200);
  await page.keyboard.press("1");
  await page.waitForTimeout(300);
  for (const [down, up] of [[300, 600], [3300, 3700]]) {
    await page.keyboard.down("Space");
    await page.waitForTimeout(up - down);
    await page.keyboard.up("Space");
    await page.waitForTimeout(down === 300 ? 2700 : 0);
  }
  await page.keyboard.press("Enter");
  await page.waitForTimeout(5000);
  await browser.close();
  continue;
}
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
const pinnedWant = "ask|Sent -- thank you! Hold SPACE to say more.";
if (!pinnedOk.every((p) => p === pinnedWant) || pinnedOk.length !== 2) { failed = true; console.log("FAIL pinned", pinnedOk); }
else console.log("ok   pinned stays on the question");
if (entries.length !== 6) { failed = true; console.log("FAIL entries", entries); }
server.kill();
process.exit(failed ? 1 : 0);
