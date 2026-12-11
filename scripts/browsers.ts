// The installed browsers the scripts drive through puppeteer-core (Firefox over WebDriver BiDi).
// Playwright's own Firefox is a patched build without the on-device speech model, so it is not used.
import type { PuppeteerNode } from "puppeteer-core";

export type Which = "firefox" | "chrome";

const win = process.platform === "win32";
export const exe = {
  firefox: Bun.env.FIREFOX ?? (win ? "C:/Program Files/Mozilla Firefox/firefox.exe" : (Bun.which("firefox") ?? "firefox")),
  chrome: Bun.env.CHROME ?? (win ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : (Bun.which("google-chrome") ?? "google-chrome")),
};

export function launchBrowser(puppeteer: PuppeteerNode, which: Which) {
  return which === "firefox"
    ? puppeteer.launch({
        browser: "firefox",
        executablePath: exe.firefox,
        headless: true,
        extraPrefsFirefox: {
          "media.webspeech.recognition.model-download.prompt.testing": true,
          "media.navigator.permission.disabled": true,
          "browser.ai.control.speechRecognition": "available",
        },
      })
    : puppeteer.launch({
        browser: "chrome",
        executablePath: exe.chrome,
        headless: true,
        args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream"],
      });
}
