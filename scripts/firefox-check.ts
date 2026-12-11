// Real recognition check in the installed Firefox (160+), no mic and no human needed:
// launches Firefox over WebDriver BiDi with a throwaway profile, installs the en-US model
// (download prompt bypassed by a test pref), feeds public/sample.wav through the self-test,
// and prints what Firefox heard. bun run firefox-check  (FIREFOX=/path/to/firefox to override)
import puppeteer from "puppeteer-core";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const exe = Bun.env.FIREFOX ?? (process.platform === "win32" ? "C:/Program Files/Mozilla Firefox/firefox.exe" : Bun.which("firefox") ?? "firefox");
const PORT = "8798";
const server = Bun.spawn(["bun", join(import.meta.dir, "../src/server.ts")], {
  env: { ...Bun.env, PORT, DATA_DIR: await mkdtemp(join(tmpdir(), "booth-ff-")) },
  stdout: "ignore",
});
await Bun.sleep(800);
const browser = await puppeteer.launch({
  browser: "firefox",
  executablePath: exe,
  headless: true,
  extraPrefsFirefox: {
    "media.webspeech.recognition.model-download.prompt.testing": true,
    "media.navigator.permission.disabled": true,
    "browser.ai.control.speechRecognition": "available",
  },
});
let ok = false;
try {
  const p = await browser.newPage();
  await p.goto(`http://localhost:${PORT}/selftest.html`);
  console.log("install:", await p.evaluate(() => (window as any).SpeechRecognition.install({ langs: ["en-US"], processLocally: true })));
  await p.reload();
  await p.waitForFunction(() => document.getElementById("mode")!.textContent!.includes("warm"), { timeout: 10000 });
  await p.click("#sample-btn");
  await p.waitForFunction(() => document.getElementById("score")!.textContent !== "-", { timeout: 30000 });
  const heard = await p.$eval("#heard", (e) => e.textContent);
  const score = await p.$eval("#score", (e) => e.textContent!);
  console.log("heard:", heard);
  console.log("score:", score);
  ok = Number.parseInt(score) >= 70;
} finally {
  await browser.close();
  server.kill();
}
process.exit(ok ? 0 : 1);
