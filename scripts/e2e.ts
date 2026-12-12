// End-to-end check of the kiosk flow with a fake SpeechRecognition (no mic needed).
// bun run e2e [chrome|firefox]  -- starts its own server on a temp data dir and drives the installed
// browser(s) through puppeteer-core; no argument runs both.
import puppeteer from "puppeteer-core";
import { launchBrowser, type Which } from "./browsers";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const browsers: Which[] = Bun.argv[2] ? [Bun.argv[2] as Which] : ["chrome", "firefox"];
const PORT = "8799";
const want = { warm: "make it swim backwards", growing: "first thought second thought", cloud: "let me ride the coaster", click: "tap tap seal", early: "ride the seal" };
let failed = false;
const sleep = (ms: number) => Bun.sleep(ms);
for (const which of browsers) {
console.log("--", which);
const dataDir = await mkdtemp(join(tmpdir(), "booth-e2e-"));
const server = Bun.spawn(["bun", join(import.meta.dir, "../src/server.ts")], { env: { ...Bun.env, PORT, DATA_DIR: dataDir }, stdout: "ignore" });
await sleep(800);
const pinnedOk: string[] = [];
let longOk = false;
// warm is Firefox's session shape; early is Chrome's on-device one (talk before the key)
const modes = ["growing", "cloud", "pinned", "click", "long", which === "firefox" ? "warm" : "early"] as const;
for (const mode of modes) {
const browser = await launchBrowser(puppeteer, which);
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
await page.evaluateOnNewDocument((mode) => {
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
      push("bystander noise", true, 2200);   // after release
    }
    stop() { this.abort(); } abort() { this._t.forEach(clearTimeout); setTimeout(() => this.onend?.(), 10); }
  }
  class Growing {
    // Firefox shape: one growing non-final result; the last word is withheld until the next
    // word or stop() ends the stream (Mozilla D324701)
    static async available() { return "available"; }
    start() { this.heard = []; (window as any).__rec = this; this.onstart?.(); }
    speak(t) { this.heard.push(...t.split(" ")); this.onresult?.({ resultIndex: 0, results: [R(this.heard.slice(0, -1).join(" "), false)] }); }
    stop() { setTimeout(() => { if (this.heard.length) this.onresult?.({ resultIndex: 0, results: [R(this.heard.join(" "), true)] }); this.onend?.(); }, 200); }
    abort() { setTimeout(() => this.onend?.(), 10); }
  }
  class Cloud {
    start() { this.onstart?.(); this._t = [setTimeout(() => this.onresult?.({ resultIndex: 0, results: [R("let me ride", false)] }), 100)]; }
    stop() { this._t.forEach(clearTimeout); setTimeout(() => { this.onresult?.({ resultIndex: 0, results: [R(mode === "click" ? "tap tap seal" : "let me ride the coaster", true)] }); this.onend?.(); }, 50); }
    abort() { this._t.forEach(clearTimeout); setTimeout(() => this.onend?.(), 10); }
  }
  class Early {
    // Chrome on-device: hears whatever is said while open; a phrase stays interim and turns final
    // only some time later, so talk before the key can land after it goes down
    static async available() { return "available"; }
    start() { this.res = []; this.live = true; (window as any).__early = this; this.onstart?.(); }
    emit() { this.onresult?.({ resultIndex: 0, results: this.res }); }
    say(t, late) { const i = this.res.length; this.res.push(R(t, false)); this.emit();
      setTimeout(() => { if (this.live) { this.res[i] = R(t, true); this.emit(); } }, late); }
    stop() { setTimeout(() => { this.res = this.res.map((r) => R(r[0].transcript, true)); this.emit(); this.live = false; this.onend?.(); }, 50); }
    abort() { this.live = false; setTimeout(() => this.onend?.(), 10); }
  }
  (window as any).__say = (t, late) => (window as any).__early?.live && (window as any).__early.say(t, late);
  (window as any).SpeechRecognition = mode === "early" ? Early : mode === "warm" ? Warm : mode === "growing" || mode === "long" ? Growing : Cloud;
}, mode);
if (mode === "click") {
  // mouse/touchpad only: click a card, press and hold the on-screen SPACE key, click ENTER
  await page.goto(`http://localhost:${PORT}/`);
  await sleep(300);
  await page.click(".card");
  await sleep(300);
  const box = (await (await page.$("#k-talk"))!.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await sleep(300);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/holding-${which}.png` });
  await page.mouse.move(box.x + box.width + 200, box.y - 100); // drift off the key while holding
  await page.mouse.up();
  await sleep(200);
  await page.click("#k-send");
  await sleep(400);
  await browser.close();
  continue;
}
if (mode === "pinned") {
  // pinned by index: no picker, no thanks screen; two sends in a row stay on the question
  await page.goto(`http://localhost:${PORT}/?game=2`);
  await sleep(300);
  for (let i = 0; i < 2; i++) {
    await page.keyboard.down("Space");
    await sleep(300);
    await page.keyboard.up("Space");
    await page.keyboard.press("Enter");
    await sleep(400);
    pinnedOk.push(await page.evaluate(() => document.body.dataset.screen + "|" + document.getElementById("placeholder")!.textContent));
  }
  await browser.close();
  continue;
}
if (mode === "long") {
  // a long answer stays on the page: the keys stay in view and the newest word is visible
  await page.goto(`http://localhost:${PORT}/`);
  await sleep(200);
  await page.keyboard.press("1");
  await sleep(300);
  await page.keyboard.down("Space");
  await sleep(100);
  await page.evaluate((t) => (window as any).__rec.speak(t), "the seal could not dive ".repeat(60) + "LASTWORD");
  await sleep(300);
  longOk = await page.evaluate(() => {
    const bar = document.getElementById("bar")!.getBoundingClientRect();
    const keys = document.querySelector(".keys")!.getBoundingClientRect();
    const r = document.createRange();
    r.selectNodeContents(document.getElementById("live")!.textContent ? document.getElementById("live")! : document.getElementById("said")!);
    const last = [...r.getClientRects()].at(-1)!;
    return keys.bottom <= innerHeight && keys.top >= bar.bottom - 1 && last.bottom <= bar.bottom + 1 && last.top >= bar.top;
  });
  await page.keyboard.up("Space");
  await page.keyboard.press("Escape"); // not sent: entries stay at 6
  await sleep(300);
  await browser.close();
  continue;
}
if (mode === "early") {
  // the visitor talks after opening the card, then holds SPACE: only the held words count
  await page.goto(`http://localhost:${PORT}/`);
  await sleep(200);
  await page.keyboard.press("1");
  await sleep(300);
  await page.evaluate(() => (window as any).__say("someone chatting", 500));
  await sleep(100);
  await page.keyboard.down("Space");
  await sleep(100);
  await page.evaluate(() => (window as any).__say("ride the seal", 100));
  await sleep(200);
  await page.keyboard.up("Space");
  await page.keyboard.press("Enter");
  await sleep(1500);
  await browser.close();
  continue;
}
if (mode === "growing") {
  // chatter before the key, then speak, release, think, speak again, ENTER at release:
  // no word lost, none repeated, the chatter's withheld last word not in the answer
  await page.goto(`http://localhost:${PORT}/`);
  await sleep(200);
  await page.keyboard.press("1");
  await sleep(300);
  await page.evaluate(() => (window as any).__rec?.speak("someone chatting")); // no session yet in Chrome: nobody hears it
  await sleep(100);
  for (const said of ["first thought", "second thought"]) {
    await page.keyboard.down("Space");
    await sleep(300); // past the key-down flush of the chatter (fake stop() takes 200 ms)
    await page.evaluate((t) => (window as any).__rec.speak(t), said);
    await sleep(200);
    await page.keyboard.up("Space");
    if (said === "first thought") await sleep(1500);
  }
  await page.keyboard.press("Enter");
  await sleep(1500);
  await browser.close();
  continue;
}
await page.goto(`http://localhost:${PORT}/`);
await sleep(200);
await page.keyboard.press(mode === "warm" ? "1" : "2");
await sleep(300);
await page.keyboard.down("Space");
await sleep(500);
await page.keyboard.up("Space");
await page.keyboard.press("Enter"); // pressed immediately: must wait for the tail
await sleep(2500);
await browser.close();
}
const entries = (await Bun.file(join(dataDir, "2026-12-11-demo-day.jsonl")).text().catch(() => "")).split("\n").filter(Boolean).map((l) => JSON.parse(l).text);
for (const [mode, text] of Object.entries(want).filter(([m]) => (modes as readonly string[]).includes(m))) {
  const ok = entries.includes(text);
  failed ||= !ok;
  console.log(ok ? "ok  " : "FAIL", mode, JSON.stringify(text));
}
const pinnedWant = "ask|Sent -- thank you! Hold SPACE to say more.";
if (!pinnedOk.every((p) => p === pinnedWant) || pinnedOk.length !== 2) { failed = true; console.log("FAIL pinned", pinnedOk); }
else console.log("ok   pinned stays on the question");
if (!longOk) { failed = true; console.log("FAIL long answer leaves the page"); }
else console.log("ok   long answer stays on the page");
if (entries.length !== 6) { failed = true; console.log("FAIL entries", entries); }
server.kill();
await server.exited;
}
process.exit(failed ? 1 : 0);
