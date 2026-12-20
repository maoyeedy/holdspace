// README screenshots from fixed lorem ipsum: the setup page (cards and answers) and the kiosk
// picker, for 2, 3, 4 and 8 cards, and answer.webp: on a card's question, a visitor holds SPACE while
// words stream in, and sends. Same seed, same text, so a rerun only shows layout changes. The clip is
// also written as answer.webm, answer.mp4 and answer.gif: Telegram plays the MP4 and converts the GIF.
// Usage: bun scripts/shots.ts [out dir, default shots/]; needs ffmpeg with libwebp, libvpx and x264.
// The booth server starts on a dynamic port (scripts/booth.ts); uncaught page errors fail the run.
// A failure still exits nonzero, but the browser, the page and the frames dir are cleaned up first.
import type { Page } from "@playwright/test";
import { launchBrowser } from "./browsers";
import { startBooth } from "./booth";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { toToml } from "../src/lib.js";

const OUT = resolve(Bun.argv[2] ?? join(import.meta.dir, "../shots"));
const COUNTS = [2, 3, 4, 8];
const PALETTE = ["#4f7d4b", "#d9534a", "#3d6f9e", "#c07a2c", "#7a5aa6", "#2f7f7a"]; // public/setup.js
const WORDS = (
  "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore " +
  "et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo " +
  "consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint " +
  "occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum"
).split(" ");

// mulberry32: a fixed seed gives the same lorem on every run
let seed = 7;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const words = (n: number) => Array.from({ length: n }, () => WORDS[int(0, WORDS.length - 1)]).join(" ");
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const sentence = (lo: number, hi: number, end = ".") => cap(words(int(lo, hi))) + end;

/** Records the answer flow at 1280x720 into an animated WebP and the same clip as WebM, MP4 and
 *  GIF: frames are screenshots with their real timing, joined by ffmpeg. The fake recognizer shows
 *  words as they are "said". A `base` of `answer` writes answer.webp/.webm/.mp4/.gif. */
async function record(page: Page, base: string, url: string) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${url}/`);
  await Bun.sleep(600);
  await page.keyboard.press("2"); // the picker is still; the recording starts on the question
  await Bun.sleep(800);
  const frames: { file: string; t: number }[] = [];
  const dir = await mkdtemp(join(tmpdir(), "holdspace-frames-"));
  let on = true;
  // Screenshots run until the recording stops. A failure resolves to the error instead of
  // rejecting, so it is never an unhandled rejection; the awaits below re-throw it.
  const shooting = (async () => {
    while (on) {
      const file = join(dir, `${String(frames.length).padStart(4, "0")}.png`);
      await page.screenshot({ path: file });
      frames.push({ file, t: performance.now() });
    }
  })().catch((err: unknown) => err);
  let failure: unknown;
  try {
    const said = sentence(14, 18);
    await Bun.sleep(1000);
    await page.keyboard.down("Space");
    await Bun.sleep(400);
    for (const w of said.split(" ")) {
      await page.evaluate((w: string) => window.__rec!.speak(w), w);
      await Bun.sleep(170);
    }
    await Bun.sleep(300);
    await page.keyboard.up("Space");
    await Bun.sleep(900);
    await page.keyboard.press("Enter");
    await Bun.sleep(1300);
    on = false;
    const shot = await shooting;
    if (shot !== undefined) throw shot;
    const list = frames.map((f, i) => `file '${f.file.replaceAll("\\", "/")}'\nduration ${(((frames[i + 1]?.t ?? f.t + 100) - f.t) / 1000).toFixed(3)}`).join("\n");
    await writeFile(join(dir, "list.txt"), list + `\nfile '${frames.at(-1)!.file.replaceAll("\\", "/")}'\n`);
    const input = ["-f", "concat", "-safe", "0", "-i", join(dir, "list.txt")];
    const ff = (args: string[], out: string) => {
      const p = Bun.spawnSync(["ffmpeg", "-y", "-loglevel", "error", ...input, ...args, "-an", out]);
      if (p.exitCode !== 0) throw new Error(p.stderr.toString());
    };
    ff(["-vf", "fps=15", "-c:v", "libwebp_anim", "-lossless", "0", "-q:v", "80", "-loop", "0"], `${base}.webp`);
    // Telegram plays MP4 (H.264) and converts GIF to it; WebM VP9 is there to test whether it plays
    ff(["-vf", "fps=15", "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p", "-crf", "30", "-b:v", "0"], `${base}.webm`);
    ff(["-vf", "fps=15", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "slow", "-movflags", "+faststart"], `${base}.mp4`);
    ff(["-vf", "fps=15,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse", "-loop", "0"], `${base}.gif`);
  } catch (err) {
    failure = err;
  } finally {
    // Stop the screenshot loop and await it even when the recording failed mid-way, and clean the
    // frames dir, so no failure leaks them; KEEP_FRAMES keeps the dir and prints its path.
    on = false;
    const shot = await shooting;
    if (failure === undefined && shot !== undefined) failure = shot;
    if (Bun.env.KEEP_FRAMES) console.log(dir);
    else {
      try {
        await rm(dir, { recursive: true, force: true });
      } catch (err) {
        // A cleanup error never masks the recording failure; without one it fails the run.
        if (failure === undefined) failure = err;
        else console.error(`could not remove frames dir ${dir}:`, err);
      }
    }
  }
  if (failure !== undefined) throw failure;
}

await mkdir(OUT, { recursive: true });
const browser = await launchBrowser();
const pageErrors: string[] = [];
let failure: unknown;
try {
  for (const n of COUNTS) {
    seed = 7; // each count starts from the same text, so card 1 reads the same in every shot
    const cards = Array.from({ length: n }, (_, i) => ({
      id: `card-${i + 1}`,
      name: cap(words(int(1, 3))),
      question: sentence(6, 12, "?"),
      color: PALETTE[i % PALETTE.length],
      hints: [],
    }));
    const tmp = await mkdtemp(join(tmpdir(), "holdspace-shots-"));
    // Each level records the first error it saw and rethrows it after its own cleanup, so a
    // cleanup error never masks a failure from the work inside it.
    let tmpFailure: unknown;
    try {
      const dir = join(tmp, "spring-jam"); // the setup page shows this folder name
      await mkdir(dir);
      await writeFile(join(dir, "booth.toml"), toToml({ title: "Spring Jam", lang: "en-US", cards }));
      const start = Date.parse("2026-05-14T13:00:00Z");
      const entries = Array.from({ length: 12 }, (_, i) => {
        const c = cards[int(0, n - 1)];
        const text = Array.from({ length: int(1, 3) }, () => sentence(5, 18)).join(" ");
        return JSON.stringify({ ts: new Date(start + i * 7 * 60_000).toISOString(), card: c.id, question: c.question, text });
      });
      await writeFile(join(dir, "answers.jsonl"), entries.join("\n") + "\n");
      const booth = await startBooth({ dir });
      let boothFailure: unknown;
      try {
        const page = await browser.newPage();
        let pageFailure: unknown;
        try {
          page.on("pageerror", (e) => pageErrors.push(e.message));
          await page.addInitScript(() => {
            // words arrive as interim results while held; stop() makes them final, like Chrome
            window.SpeechRecognition = class {
              declare heard: string[];
              declare onstart: (() => void) | null;
              declare onresult: ((e: FakeRecognitionEvent) => void) | null;
              declare onend: (() => void) | null;
              static async available(): Promise<FakeRecognitionStatus> {
                return "available";
              }
              start() {
                this.heard = [];
                window.__rec = this;
                this.onstart?.();
              }
              speak(w: string) {
                this.heard.push(w);
                this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: this.heard.join(" ") }], { isFinal: false })] });
              }
              stop() {
                setTimeout(() => {
                  if (this.heard.length) this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: this.heard.join(" ") }], { isFinal: true })] });
                  this.onend?.();
                }, 150);
              }
              abort() {
                setTimeout(() => this.onend?.(), 10);
              }
            };
          });
          await page.setViewportSize({ width: 1440, height: 900 });
          await page.goto(`${booth.url}/setup`);
          await page.addStyleTag({ content: "#files { visibility: hidden; }" }); // the temp path names the user
          await Bun.sleep(600);
          await page.screenshot({ path: join(OUT, `setup-${n}.png`) });
          await page.setViewportSize({ width: 1920, height: 1080 });
          await page.goto(`${booth.url}/`);
          await Bun.sleep(600);
          await page.screenshot({ path: join(OUT, `kiosk-${n}.png`) });
          if (n === 3) await record(page, join(OUT, "answer"), booth.url);
        } catch (err) {
          pageFailure = err;
        } finally {
          try {
            await page.close();
          } catch (err) {
            // A close error never masks the page failure above; without one it fails the run.
            if (pageFailure === undefined) pageFailure = err;
          }
        }
        if (pageFailure !== undefined) throw pageFailure;
      } catch (err) {
        boothFailure = err;
      } finally {
        try {
          await booth.close();
        } catch (err) {
          // A close error never masks the page failure above; without one it fails the run.
          if (boothFailure === undefined) boothFailure = err;
        }
      }
      if (boothFailure !== undefined) throw boothFailure;
    } catch (err) {
      tmpFailure = err;
    } finally {
      try {
        await rm(tmp, { recursive: true, force: true });
      } catch (err) {
        // A cleanup error never masks the failure above; without one it fails the run.
        if (tmpFailure === undefined) tmpFailure = err;
      }
    }
    if (tmpFailure !== undefined) throw tmpFailure;
  }
} catch (err) {
  failure = err;
} finally {
  // Always close the browser; a close error never masks a failure from the run above.
  try {
    await browser.close();
  } catch (err) {
    if (failure === undefined) failure = err;
  }
}
if (failure !== undefined) throw failure;
if (pageErrors.length) {
  for (const e of pageErrors) console.error("pageerror", e);
  process.exit(1);
}
console.log(OUT);
