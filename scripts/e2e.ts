// End-to-end check of the kiosk flow in the installed Google Chrome with a fake SpeechRecognition
// (no mic needed). Starts its own server on a temp data dir. Modes beyond the flow itself: hidden
// (the tab hidden while the key is down) and setup (no usable model). E2E_MODES=a,b runs only those.
import puppeteer from "puppeteer-core";
import { launchBrowser } from "./browsers";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = "8799";
const want = { stale: "old card still counts", growing: "first thought second thought", flow: "let me ride the coaster", click: "tap tap seal", early: "ride the seal" };
let failed = false;
const sleep = (ms: number) => Bun.sleep(ms);
const dataDir = await mkdtemp(join(tmpdir(), "booth-e2e-"));
const server = Bun.spawn(["node", join(import.meta.dir, "../src/server.js"), dataDir], { env: { ...Bun.env, PORT }, stdout: "ignore" });
await sleep(800);
const pinnedOk: string[] = [];
let longOk = false;
const only = Bun.env.E2E_MODES?.split(",");
const all = ["growing", "flow", "pinned", "click", "long", "hidden", "setup", "early", "stale", "crowded"] as const;
const modes = (only ? all.filter((m) => only.includes(m)) : all) as typeof all;
const guards: Record<string, boolean> = {};
for (const mode of modes) {
  const browser = await launchBrowser(puppeteer);
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e instanceof Error ? e.message : String(e)));
  page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
  await page.evaluateOnNewDocument((mode) => {
    const R = (t: string, f: boolean): FakeRecognitionResult => Object.assign([{ transcript: t }], { isFinal: f });
    class Growing {
      // one growing non-final result; the last word arrives only when stop() ends the stream
      declare heard: string[];
      declare stops: number;
      declare onstart: (() => void) | null;
      declare onresult: ((e: FakeRecognitionEvent) => void) | null;
      declare onend: (() => void) | null;
      static async available(): Promise<FakeRecognitionStatus> {
        return "available";
      }
      start() {
        this.heard = [];
        this.stops = 0;
        window.__starts = (window.__starts ?? 0) + 1;
        window.__rec = this;
        this.onstart?.();
      }
      speak(t: string) {
        this.heard.push(...t.split(" "));
        this.onresult?.({ resultIndex: 0, results: [R(this.heard.slice(0, -1).join(" "), false)] });
      }
      stop() {
        this.stops++;
        setTimeout(() => {
          if (this.heard.length) this.onresult?.({ resultIndex: 0, results: [R(this.heard.join(" "), true)] });
          this.onend?.();
        }, 200);
      }
      abort() {
        this.stops++;
        setTimeout(() => this.onend?.(), 10);
      }
    }
    class Simple {
      declare _t: ReturnType<typeof setTimeout>[];
      declare onstart: (() => void) | null;
      declare onresult: ((e: FakeRecognitionEvent) => void) | null;
      declare onend: (() => void) | null;
      static async available(): Promise<FakeRecognitionStatus> {
        return "available";
      }
      start() {
        this.onstart?.();
        this._t = [setTimeout(() => this.onresult?.({ resultIndex: 0, results: [R("let me ride", false)] }), 100)];
      }
      stop() {
        this._t.forEach(clearTimeout);
        setTimeout(() => {
          this.onresult?.({ resultIndex: 0, results: [R(mode === "click" ? "tap tap seal" : mode === "stale" ? "old card still counts" : "let me ride the coaster", true)] });
          this.onend?.();
        }, 50);
      }
      abort() {
        this._t.forEach(clearTimeout);
        setTimeout(() => this.onend?.(), 10);
      }
    }
    class Early {
      // Chrome on-device: hears whatever is said while open; a phrase stays interim and turns final
      // only some time later, so talk before the key can land after it goes down
      declare res: FakeRecognitionResult[];
      declare live: boolean;
      declare onstart: (() => void) | null;
      declare onresult: ((e: FakeRecognitionEvent) => void) | null;
      declare onend: (() => void) | null;
      static async available(): Promise<FakeRecognitionStatus> {
        return "available";
      }
      start() {
        this.res = [];
        this.live = true;
        window.__early = this;
        this.onstart?.();
      }
      emit() {
        this.onresult?.({ resultIndex: 0, results: this.res });
      }
      say(t: string, late: number) {
        const i = this.res.length;
        this.res.push(R(t, false));
        this.emit();
        setTimeout(() => {
          if (this.live) {
            this.res[i] = R(t, true);
            this.emit();
          }
        }, late);
      }
      stop() {
        setTimeout(() => {
          this.res = this.res.map((r) => R(r[0].transcript, true));
          this.emit();
          this.live = false;
          this.onend?.();
        }, 50);
      }
      abort() {
        this.live = false;
        setTimeout(() => this.onend?.(), 10);
      }
    }
    window.__say = (t: string, late: number) => {
      const early = window.__early;
      return early?.live && early.say(t, late);
    };
    const SR: FakeSpeechRecognitionStatic = mode === "early" ? Early : mode === "growing" || mode === "long" || mode === "hidden" ? Growing : Simple;
    if (mode === "setup") SR.available = async () => "unavailable"; // the model can't be used: setup screen
    window.SpeechRecognition = SR;
  }, mode);
  if (mode === "hidden") {
    // a tab hidden while the key is down: the key counts as released, no session stays open
    await page.goto(`http://localhost:${PORT}/?card=1`);
    await sleep(300);
    await page.keyboard.down("Space");
    await sleep(300);
    await page.evaluate(() => window.__rec!.speak("words said while held"));
    await sleep(200);
    const starts = await page.evaluate(() => window.__starts);
    await page.evaluate(() => {
      Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await sleep(500);
    guards.hidden = await page.evaluate((starts) => {
      return !document.body.classList.contains("holding") && window.__rec!.stops! >= 1 && (window.__starts ?? 0) === starts;
    }, starts);
    await page.keyboard.up("Space");
    await browser.close();
    continue;
  }
  if (mode === "setup") {
    // no usable model: the setup screen, not a kiosk that fails on every hold
    await page.goto(`http://localhost:${PORT}/?card=2`);
    await sleep(300);
    guards.setup = await page.evaluate(() => document.body.dataset.screen === "setup" && document.getElementById("setup-msg")!.textContent !== "");
    await browser.close();
    continue;
  }
  if (mode === "stale") {
    // the setup page removes the card a visitor is answering: the answer is still kept, and the
    // kiosk then reloads to the new config once nobody is talking
    await page.goto(`http://localhost:${PORT}/`);
    await sleep(300);
    await page.keyboard.press("1");
    await sleep(300);
    const api = (body: object) => fetch(`http://localhost:${PORT}/api/config`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const before = (await (await fetch(`http://localhost:${PORT}/api/config`)).json()) as BoothConfigResponse;
    await api({ title: before.title, cards: before.cards.slice(1) });
    await page.keyboard.down("Space");
    await sleep(300);
    await page.keyboard.up("Space");
    await page.keyboard.press("Enter");
    await sleep(8000); // past the kiosk's config check
    guards["stale kiosk reloads"] = await page.evaluate(() => document.body.dataset.screen === "pick" && document.querySelectorAll(".card").length === 2);
    await api({ title: before.title, cards: before.cards });
    await browser.close();
    continue;
  }
  if (mode === "crowded") {
    // the most a stand shows: 8 cards with long names and a long question, on common screens.
    // Every name fits its card under its number key, every card is on screen, the question
    // leaves the keys in view, and the last card's key (8) picks it.
    const api = (body: object) => fetch(`http://localhost:${PORT}/api/config`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const before = (await (await fetch(`http://localhost:${PORT}/api/config`)).json()) as BoothConfigResponse;
    const long = "The extraordinarily long-winded working title of a student game, part two";
    const question = "What did you think about the controls, the music, the story and the art, and would you play it again at home with friends? ".repeat(2);
    const res = await api({ title: before.title, cards: Array.from({ length: 8 }, (_, i) => ({ name: `${i} ${long}`, question, color: "#557a4a", hints: [] })) });
    guards["crowded config saves"] = res.ok;
    for (const [w, h] of [
      [1920, 1080],
      [1366, 768],
      [1280, 720],
      [1024, 768],
    ]) {
      await page.setViewport({ width: w, height: h });
      await page.goto(`http://localhost:${PORT}/`);
      await sleep(300);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/crowded-pick-${w}.png` });
      guards[`crowded cards fit ${w}x${h}`] = await page.evaluate(() => {
        const cards = [...document.querySelectorAll(".card")];
        return (
          cards.length === 8 &&
          cards.every((c) => {
            const r = c.getBoundingClientRect(),
              s = c.querySelector(":scope > span")!,
              k = c.querySelector("kbd")!.getBoundingClientRect();
            const t = document.createRange();
            t.selectNodeContents(s);
            const text = t.getBoundingClientRect();
            const apart = text.top >= k.bottom || text.left >= k.right;
            return r.bottom <= innerHeight && r.right <= innerWidth && apart && text.bottom <= r.bottom && text.right <= r.right;
          }) &&
          parseFloat(getComputedStyle(cards[0]).fontSize) >= 12
        );
      });
      await page.keyboard.press("8");
      await sleep(300);
      guards[`crowded question fits ${w}x${h}`] = await page.evaluate(() => {
        const q = document.getElementById("question")!.getBoundingClientRect(),
          keys = document.querySelector(".keys")!.getBoundingClientRect();
        return document.getElementById("card-name")!.textContent!.startsWith("7 ") && q.bottom <= keys.top && keys.bottom <= innerHeight;
      });
    }
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/crowded.png` });
    await api({ title: before.title, cards: before.cards });
    await browser.close();
    continue;
  }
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
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/holding-${mode}.png` });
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
    await page.goto(`http://localhost:${PORT}/?card=2`);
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
    await page.evaluate((t) => window.__rec!.speak(t), "the seal could not dive ".repeat(60) + "LASTWORD");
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
    await page.keyboard.press("Escape"); // not sent: entries stay at 7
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
    await page.evaluate(() => window.__say!("someone chatting", 500));
    await sleep(100);
    await page.keyboard.down("Space");
    await sleep(100);
    await page.evaluate(() => window.__say!("ride the seal", 100));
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
    await page.evaluate(() => window.__rec?.speak("someone chatting")); // no session before the key: nobody hears it
    await sleep(100);
    for (const said of ["first thought", "second thought"]) {
      await page.keyboard.down("Space");
      await sleep(300); // past the key-down flush of the chatter (fake stop() takes 200 ms)
      await page.evaluate((t) => window.__rec!.speak(t), said);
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
  await page.keyboard.press("2");
  await sleep(300);
  await page.keyboard.down("Space");
  await sleep(500);
  await page.keyboard.up("Space");
  await page.keyboard.press("Enter"); // pressed immediately: must wait for the tail
  await sleep(2500);
  await browser.close();
}
const entries = (
  await Bun.file(join(dataDir, "answers.jsonl"))
    .text()
    .catch(() => "")
)
  .split("\n")
  .filter(Boolean)
  .map((l) => (JSON.parse(l) as BoothEntryResponse).text);
for (const [g, ok] of Object.entries(guards)) {
  failed ||= !ok;
  console.log(ok ? "ok  " : "FAIL", g);
}
for (const [mode, text] of Object.entries(want).filter(([m]) => (modes as readonly string[]).includes(m))) {
  const ok = entries.includes(text);
  failed ||= !ok;
  console.log(ok ? "ok  " : "FAIL", mode, JSON.stringify(text));
}
const pinnedWant = "ask|Sent -- thank you! Hold SPACE to say more.";
if (!only) {
  if (!pinnedOk.every((p) => p === pinnedWant) || pinnedOk.length !== 2) {
    failed = true;
    console.log("FAIL pinned", pinnedOk);
  } else console.log("ok   pinned stays on the question");
  if (!longOk) {
    failed = true;
    console.log("FAIL long answer leaves the page");
  } else console.log("ok   long answer stays on the page");
  if (entries.length !== 7) {
    failed = true;
    console.log("FAIL entries", entries);
  }
}
server.kill();
await server.exited;
process.exit(failed ? 1 : 0);
