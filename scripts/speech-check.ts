// Real recognition check in an installed browser, no mic and no human needed: feeds
// public/sample.wav through self-test step 2 and fails under 70% of words.
//   bun run speech-check firefox  -- on-device; installs the en-US model each run (throwaway profile,
//                                    download prompt bypassed by a test pref). FIREFOX=/path overrides.
//   bun run speech-check chrome   -- Google Chrome; cloud unless its local pack is installed, so the
//                                    sample is sent to Google. CHROME=/path overrides.
// Catches a broken engine, model or start(track) path; not push-to-talk timing (test that by voice).
import puppeteer from "puppeteer-core";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser, type Which } from "./browsers";

const which = (Bun.argv[2] ?? "firefox") as Which;
if (which !== "firefox" && which !== "chrome") throw new Error("usage: speech-check firefox|chrome");
const PORT = "8798";
const server = Bun.spawn(["bun", join(import.meta.dir, "../src/server.ts")], {
  env: { ...Bun.env, PORT, DATA_DIR: await mkdtemp(join(tmpdir(), "booth-check-")) },
  stdout: "ignore",
});
await Bun.sleep(800);
const browser = await launchBrowser(puppeteer, which);
let ok = false;
try {
  const p = await browser.newPage();
  await p.goto(`http://localhost:${PORT}/selftest.html`);
  if (which === "firefox") {
    console.log("install:", await p.evaluate(() => (window as any).SpeechRecognition.install({ langs: ["en-US"], processLocally: true })));
    await p.reload();
  }
  await p.waitForFunction(() => document.getElementById("mode")!.textContent!.includes(","), { timeout: 10000 });
  console.log("mode:", await p.$eval("#mode", (e) => e.textContent));
  await p.click("#sample-btn");
  await p.waitForFunction(() => document.getElementById("score")!.textContent !== "-", { timeout: 30000 });
  console.log("heard:", await p.$eval("#heard", (e) => e.textContent));
  const score = await p.$eval("#score", (e) => e.textContent!);
  console.log("score:", score);
  ok = Number.parseInt(score) >= 70;
} finally {
  await browser.close();
  server.kill();
}
process.exit(ok ? 0 : 1);
