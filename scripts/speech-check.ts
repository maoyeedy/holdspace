// Real recognition check in the installed Google Chrome, no mic and no human needed: installs the
// on-device model, feeds public/sample.wav through self-test step 2 and fails under 70% of words.
// Catches a broken engine, model or start(track) path; not push-to-talk timing (test that by voice).
import puppeteer from "puppeteer-core";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installModel, launchBrowser } from "./browsers";

const PORT = "8798";
const server = Bun.spawn(["node", join(import.meta.dir, "../src/server.js")], {
  env: { ...Bun.env, PORT, DATA_DIR: await mkdtemp(join(tmpdir(), "booth-check-")) },
  stdout: "ignore",
});
await Bun.sleep(800);
const browser = await launchBrowser(puppeteer);
let ok = false;
try {
  console.log("model:", await installModel(browser, `http://localhost:${PORT}/selftest.html`));
  const p = await browser.newPage();
  await p.goto(`http://localhost:${PORT}/selftest.html`);
  await p.waitForFunction(() => document.getElementById("model")!.textContent !== "", { timeout: 10000 });
  console.log("model status:", await p.$eval("#model", (e) => e.textContent));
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
