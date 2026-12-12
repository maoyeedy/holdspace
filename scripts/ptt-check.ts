// Real-engine push-to-talk check, no mic and no human: the kiosk (?game=1) gets a fake mic
// (Web Audio stream through the booth.mic hook) and scripted SPACE holds around clips from
// scripts/clips/ (pwsh -nop -File scripts/clips.ps1). Checks the push-to-talk rules in CLAUDE.md:
//   - talk before any hold never reaches the answer
//   - release right after the last word still keeps that word (stop() flush), within 2 s
//   - a second hold after a pause does not repeat the first
//   - ENTER straight after release saves both holds
// Word accuracy per hold is loose (<= 25% missing); the rule words are checked exactly.
//   bun scripts/ptt-check.ts firefox  -- on-device; installs the en-US model each run
//   bun scripts/ptt-check.ts chrome   -- cloud (local pack hidden), so the clips go to Google
//   PTT_LOCAL=1 (chrome): keep Chrome's local pack visible, so on-device runs when installed
//   PTT_LEAD=ms: key-down to the first word of each hold (default 300)
//   PTT_GAP=ms: quiet between the bystander's last word and the first key-down (default 0: talk right up to the key, the case that leaked)
//   PTT_WARM=0|1: override the browser's session mode (?warm=..): 0 = one session per hold in Firefox,
//     1 = a warm session in Chrome. The run also logs when each session ends after release, the
//     shape of a result object and, where the engine gives them (Chrome 153+), the start and end
//     time of each result on the session's audio timeline. PTT_TRACE=1 prints every recognizer event.
import puppeteer from "puppeteer-core";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser, type Which } from "./browsers";

const which = Bun.argv[2] as Which;
if (which !== "firefox" && which !== "chrome") throw new Error("usage: ptt-check firefox|chrome");
const CLIPS = {
  a: "the jumping level was too hard for me",
  b: "i liked the music and the colors",
  chatter: "purple elephants are dancing on the roof",
};
const LAST = { a: "me", b: "colors" };
const clipDir = join(import.meta.dir, "clips");
const b64: Record<string, string> = {};
for (const k of Object.keys(CLIPS)) b64[k] = (await readFile(join(clipDir, k + ".wav"))).toString("base64");

const words = (s: string) => s.toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean);
const PORT = "8796";
const dataDir = await mkdtemp(join(tmpdir(), "booth-ptt-"));
const server = Bun.spawn(["bun", join(import.meta.dir, "../src/server.ts")], { env: { ...Bun.env, PORT, DATA_DIR: dataDir }, stdout: "ignore" });
await Bun.sleep(800);
const browser = await launchBrowser(puppeteer, which);
const fails: string[] = [];
const check = (ok: boolean, what: string) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };
try {
  if (which === "firefox") {
    const p0 = await browser.newPage();
    await p0.goto(`http://localhost:${PORT}/selftest.html`);
    console.log("install:", await p0.evaluate(() => (window as any).SpeechRecognition.install({ langs: ["en-US"], processLocally: true })));
    await p0.close();
  }
  if (which === "chrome" && Bun.env.PTT_LOCAL) {
    // install() needs a user gesture: a real click on a throwaway button
    const p0 = await browser.newPage();
    await p0.goto(`http://localhost:${PORT}/selftest.html`);
    await p0.evaluate(() => { const b = document.createElement("button"); b.id = "inst"; b.textContent = "install"; document.body.prepend(b);
      b.onclick = () => { (window as any).__inst = (window as any).SpeechRecognition.install({ langs: ["en-US"], processLocally: true }).catch((e: any) => String(e)); }; });
    await p0.click("#inst");
    console.log("install:", await p0.evaluate(() => (window as any).__inst), await p0.evaluate(() => (window as any).SpeechRecognition.available({ langs: ["en-US"], processLocally: true })));
    await p0.close();
  }
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.evaluateOnNewDocument((clips: Record<string, string>, cloud: boolean, NOISE: number) => {
    const SR = (window as any).SpeechRecognition;
    if (cloud && SR) SR.available = async () => "unavailable";
    const w = window as any;
    w.__dbg = []; // the kiosk's recognizer event log (window.__debug), with page-clock times
    w.__debug = (m: string) => w.__dbg.push([Math.round(performance.now()), m]);
    (window as any).__status = SR?.available ? SR.available({ langs: ["en-US"], processLocally: true }) : "none";
    localStorage.setItem("booth.mic", "fake");
    let ctx: AudioContext, dest: MediaStreamAudioDestinationNode;
    // Steady low noise under the clips, like a mic in a hall (PTT_NOISE, default 0.02). Note: even
    // with it, the pre-fix speech.js (53c3500) passes here; the voice bugs did not reproduce.
    const ensure = () => {
      if (ctx) return;
      ctx = new AudioContext(); dest = ctx.createMediaStreamDestination();
      const n = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * NOISE;
      const src = ctx.createBufferSource(); src.buffer = n; src.loop = true; src.connect(dest); src.start();
    };
    navigator.mediaDevices.getUserMedia = async () => { ensure(); return dest.stream; };
    (window as any).__play = async (k: string) => {
      ensure(); await ctx.resume();
      const bin = Uint8Array.from(atob(clips[k]!), (c) => c.charCodeAt(0));
      const buf = await ctx.decodeAudioData(bin.buffer);
      const s = ctx.createBufferSource(); s.buffer = buf; s.connect(dest); s.start();
      return buf.duration * 1000;
    };
  }, b64, which === "chrome" && !Bun.env.PTT_LOCAL, Number(Bun.env.PTT_NOISE ?? 0.02));
  await page.goto(`http://localhost:${PORT}/?game=1${Bun.env.PTT_WARM ? "&warm=" + Bun.env.PTT_WARM : ""}`);
  await page.waitForFunction(() => !document.getElementById("ask")!.hidden, { timeout: 15000 });
  const bar = () => page.evaluate(() => (document.getElementById("said")!.textContent + " " + document.getElementById("live")!.textContent).trim());
  const error = () => page.evaluate(() => { const e = document.getElementById("error")!; return e.hidden ? "" : e.textContent; });
  await Bun.sleep(3000); // warm session and model load
  const dbg = () => page.evaluate(() => (window as any).__dbg as [number, string][]);
  const shape = (await dbg()).find(([, m]) => m.startsWith("shape"));
  console.log("on-device status:", await page.evaluate(() => (window as any).__status), "mode:", await page.evaluate(() => document.body.dataset.mic), "label:", await page.evaluate(() => document.getElementById("mode")!.textContent));
  if (shape) console.log("result shape:", shape[1]);
  await Bun.sleep(await page.evaluate(() => (window as any).__play("chatter")) + Number(Bun.env.PTT_GAP ?? 0)); // bystander, no key down

  const holds: string[] = [];
  for (const k of ["a", "b"] as const) {
    const before = await bar();
    const down = await page.evaluate(() => performance.now());
    await page.keyboard.down("Space");
    console.log(`hold ${k}: key-down at ${(down / 1000).toFixed(2)} s on the page clock`);
    await Bun.sleep(Number(Bun.env.PTT_LEAD ?? 300)); // key-down to first word
    const ms = await page.evaluate((k) => (window as any).__play(k), k);
    const played = Date.now();
    let first = -1;
    while (Date.now() - played < ms - 100) {
      if (first < 0 && (await bar()).length > before.length) first = Date.now() - played;
      await Bun.sleep(20);
    }
    console.log(`hold ${k}: first text ${first} ms after the first word`); // release on the heels of the last word
    const up = await page.evaluate(() => performance.now()); // just before the key-up
    await page.keyboard.up("Space");
    const rel = Date.now();
    if (k === "b") { await page.keyboard.press("Enter"); break; }
    let got = "";
    while (Date.now() - rel < 4000) {
      got = await bar();
      if (words(got).includes(LAST[k])) break;
      await Bun.sleep(50);
    }
    const lag = Date.now() - rel;
    console.log(`hold ${k}: "${got.slice(before.length).trim()}" (last word after ${lag} ms)`);
    const ended = await page.evaluate((up) => ((window as any).__dbg as [number, string][]).find(([t, m]) => m === "end" && t >= up)?.[0], up);
    // the end commits the last words; Chrome often ends the session by itself just before the key-up
    console.log(`hold ${k}: session ended ${ended ? "within " + Math.round(ended - up) + " ms of the key-up" : "before the key-up, or not at all"}`);
    check(lag <= 2000, `hold ${k}: last word "${LAST[k]}" shown within 2 s of release`);
    holds.push(got.slice(before.length));
    await Bun.sleep(2000); // pause to think
  }
  await Bun.sleep(4000);
  const stamp = await page.evaluate(() => (window as any).__dbg.filter(([, m]) => m.includes(" start ")).map(([t, m]) => [t, m]) as [number, string][]);
  if (!stamp.length) console.log("no result carries speechStartTime in this engine");
  for (const [t, m] of stamp) console.log(`  ${(t / 1000).toFixed(2)} s ${m}`);
  const err = await error();
  if (err) console.log("kiosk error:", err);
  if (Bun.env.PTT_TRACE) for (const [t, m] of await dbg()) console.log(`  ${(t / 1000).toFixed(3)} s ${m}`); // every recognizer event
  const files = await readdir(dataDir);
  const entry = files.length ? JSON.parse((await readFile(join(dataDir, files[0]!), "utf8")).trim().split("\n").at(-1)!).text ?? "" : "";
  console.log(`saved: "${entry}"`);
  const said = words(entry);
  const miss = (k: keyof typeof CLIPS) => words(CLIPS[k]).filter((w) => !said.includes(w)).length / words(CLIPS[k]).length;
  check(!err, "no speech error on screen");
  for (const k of ["a", "b"] as const) {
    check(miss(k) <= 0.25, `hold ${k}: at most 25% of words missing (${Math.round(miss(k) * 100)}%)`);
    check(said.includes(LAST[k]), `hold ${k}: last word "${LAST[k]}" saved`);
  }
  check(said.filter((w) => w === "jumping").length === 1, "first hold not repeated");
  check(!["purple", "elephants", "dancing", "roof"].some((w) => said.includes(w)), "talk before any hold left out");
} finally {
  await browser.close();
  server.kill();
}
console.log(fails.length ? `${fails.length} failed` : "all ok");
process.exit(fails.length ? 1 : 0);
