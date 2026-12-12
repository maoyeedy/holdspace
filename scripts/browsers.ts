// The installed Google Chrome the scripts drive through puppeteer-core. CHROME=/path overrides.
import type { PuppeteerNode, Browser, Page } from "puppeteer-core";

const win = process.platform === "win32";
const chrome = Bun.env.CHROME ?? (win ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : (Bun.which("google-chrome") ?? "google-chrome"));

export function launchBrowser(puppeteer: PuppeteerNode) {
  return puppeteer.launch({
    browser: "chrome",
    executablePath: chrome,
    headless: true,
    args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream"],
  });
}

/** Installs Chrome's on-device en-US model; install() needs a user gesture, so a real click. */
export async function installModel(browser: Browser, url: string) {
  const p: Page = await browser.newPage();
  await p.goto(url);
  await p.evaluate(() => {
    const b = document.createElement("button");
    b.id = "inst";
    b.textContent = "install";
    document.body.prepend(b);
    b.onclick = () => { (window as any).__inst = (window as any).SpeechRecognition.install({ langs: ["en-US"], processLocally: true }).catch((e: any) => String(e)); };
  });
  await p.click("#inst");
  const res = await p.evaluate(() => (window as any).__inst);
  const status = await p.evaluate(() => (window as any).SpeechRecognition.available({ langs: ["en-US"], processLocally: true }));
  await p.close();
  return { install: res, status };
}
