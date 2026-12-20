// Real recognition check in the installed Google Chrome, no mic and no human needed: installs the
// on-device model, feeds public/sample.wav through self-test step 2 and fails under 70% of words.
// Catches a broken engine, model or start(track) path; not push-to-talk timing (test that by voice).
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installModel, launchBrowser } from "./browsers";

const PORT = "8798";
const server = Bun.spawn(["node", join(import.meta.dir, "../src/server.js"), await mkdtemp(join(tmpdir(), "booth-check-"))], {
  env: { ...Bun.env, PORT },
  stdout: "ignore",
});
await Bun.sleep(800);
const browser = await launchBrowser();
let ok: boolean;
try {
  console.log("model:", await installModel(browser, `http://localhost:${PORT}/selftest.html`));
  const p = await browser.newPage();
  p.on("pageerror", (e) => console.log("pageerror", e.message));
  p.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
  await p.goto(`http://localhost:${PORT}/selftest.html`);
  await p.waitForFunction(() => document.getElementById("model")!.textContent !== "", undefined, { timeout: 10000 });
  console.log("model status:", await p.locator("#model").textContent());
  await p.locator("#sample-btn").click();
  await p.waitForFunction(() => document.getElementById("score")!.textContent !== "-", undefined, { timeout: 30000 });
  console.log("heard:", await p.locator("#heard").textContent());
  const score = (await p.locator("#score").textContent())!;
  console.log("score:", score);
  ok = Number.parseInt(score) >= 70;
} finally {
  await browser.close();
  server.kill();
}
process.exit(ok ? 0 : 1);
