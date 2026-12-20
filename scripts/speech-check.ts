// Real recognition check in the installed Google Chrome, no mic and no human needed: installs the
// on-device model, feeds public/sample.wav through self-test step 2 and fails under 70% of words.
// Catches a broken engine, model or start(track) path; not push-to-talk timing (test that by voice).
// The booth server starts on a dynamic port (scripts/booth.ts); uncaught page errors fail the check.
import { installModel, launchBrowser } from "./browsers";
import { startBooth } from "./booth";

const booth = await startBooth();
const browser = await launchBrowser();
const pageErrors: string[] = [];
let ok: boolean;
try {
  console.log("model:", await installModel(browser, `${booth.url}/selftest.html`));
  const p = await browser.newPage();
  p.on("pageerror", (e) => {
    console.log("pageerror", e.message);
    pageErrors.push(e.message);
  });
  p.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
  await p.goto(`${booth.url}/selftest.html`);
  await p.waitForFunction(() => document.getElementById("model")!.textContent !== "", undefined, { timeout: 10000 });
  console.log("model status:", await p.locator("#model").textContent());
  await p.locator("#sample-btn").click();
  await p.waitForFunction(() => document.getElementById("score")!.textContent !== "-", undefined, { timeout: 30000 });
  console.log("heard:", await p.locator("#heard").textContent());
  const score = (await p.locator("#score").textContent())!;
  console.log("score:", score);
  ok = Number.parseInt(score) >= 70 && pageErrors.length === 0;
  if (pageErrors.length) console.log(`${pageErrors.length} uncaught page error(s)`);
} finally {
  await browser.close();
  await booth.close();
}
process.exit(ok ? 0 : 1);
