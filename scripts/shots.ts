// README screenshots from fixed lorem ipsum: the setup page (cards and answers) and the kiosk
// picker, for 2, 3, 4 and 8 cards. Same seed, same text, so a rerun only shows layout changes.
// Usage: bun scripts/shots.ts [out dir, default shots/]; writes setup-<n>.png and kiosk-<n>.png.
import puppeteer from "puppeteer-core";
import { launchBrowser } from "./browsers";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { toToml } from "../src/lib.js";

const OUT = resolve(Bun.argv[2] ?? join(import.meta.dir, "../shots"));
const PORT = "8797";
const COUNTS = [2, 3, 4, 8];
const PALETTE = ["#4f7d4b", "#d9534a", "#3d6f9e", "#c07a2c", "#7a5aa6", "#2f7f7a"]; // public/setup.js
const WORDS = ("lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore " +
  "et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo " +
  "consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint " +
  "occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum").split(" ");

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

await mkdir(OUT, { recursive: true });
const browser = await launchBrowser(puppeteer);
for (const n of COUNTS) {
  seed = 7; // each count starts from the same text, so card 1 reads the same in every shot
  const cards = Array.from({ length: n }, (_, i) => ({
    id: `card-${i + 1}`, name: cap(words(int(1, 3))), question: sentence(6, 12, "?"), color: PALETTE[i % PALETTE.length], hints: [],
  }));
  const tmp = await mkdtemp(join(tmpdir(), "holdspace-shots-"));
  const dir = join(tmp, "demo-day"); // the setup page shows this folder name
  await mkdir(dir);
  await writeFile(join(dir, "booth.toml"), toToml({ title: "Demo day", lang: "en-US", cards }));
  const start = Date.parse("2026-05-14T13:00:00Z");
  const entries = Array.from({ length: 12 }, (_, i) => {
    const c = cards[int(0, n - 1)];
    const text = Array.from({ length: int(1, 3) }, () => sentence(5, 18)).join(" ");
    return JSON.stringify({ ts: new Date(start + i * 7 * 60_000).toISOString(), card: c.id, question: c.question, text });
  });
  await writeFile(join(dir, "answers.jsonl"), entries.join("\n") + "\n");
  const server = Bun.spawn(["node", join(import.meta.dir, "../src/server.js"), dir], { env: { ...Bun.env, PORT }, stdout: "ignore" });
  await Bun.sleep(800);
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => {
    (window as any).SpeechRecognition = class { static async available() { return "available"; } };
  });
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`http://localhost:${PORT}/setup`);
  await page.addStyleTag({ content: "#files { visibility: hidden; }" }); // the temp path names the user
  await Bun.sleep(600);
  await page.screenshot({ path: join(OUT, `setup-${n}.png`) });
  await page.setViewport({ width: 1920, height: 1080 });
  await page.goto(`http://localhost:${PORT}/`);
  await Bun.sleep(600);
  await page.screenshot({ path: join(OUT, `kiosk-${n}.png`) });
  await page.close();
  server.kill();
  await server.exited;
  await rm(tmp, { recursive: true, force: true });
}
await browser.close();
console.log(OUT);
