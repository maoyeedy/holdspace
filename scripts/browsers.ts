// The installed Google Chrome the scripts drive through Playwright. CHROME=/path overrides the channel lookup.
import { chromium, type Browser, type Page } from "@playwright/test";

export function launchBrowser() {
  const override = Bun.env.CHROME;
  return chromium.launch({
    ...(override === undefined ? { channel: "chrome" } : { executablePath: override }),
    headless: true,
    // Keep the component updater available for the on-device model, and keep Playwright's
    // --no-sandbox default from silencing recognition on Windows (docs/chrome.md).
    ignoreDefaultArgs: ["--disable-component-update", "--disable-updater-scheduler", "--no-sandbox"],
    args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream"],
  });
}

/** Installs Chrome's on-device en-US model; install() needs a user gesture, so a real click.
 * Uncaught page errors on the page fail the call. */
export async function installModel(browser: Browser, url: string) {
  const p: Page = await browser.newPage();
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  try {
    await p.goto(url);
    await p.evaluate(() => {
      const b = document.createElement("button");
      b.id = "inst";
      b.textContent = "install";
      document.body.prepend(b);
      b.onclick = () => {
        window.__inst = window.SpeechRecognition!.install!({ langs: ["en-US"], processLocally: true }).catch((e) => String(e));
      };
    });
    await p.locator("#inst").click();
    const res = await p.evaluate(() => window.__inst);
    const status = await p.evaluate(() => window.SpeechRecognition!.available!({ langs: ["en-US"], processLocally: true }));
    if (errors.length) throw new Error(`uncaught page errors on ${url}: ${errors.join("; ")}`);
    return { install: res, status };
  } finally {
    await p.close();
  }
}
