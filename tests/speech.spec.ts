import type { Page } from "@playwright/test";
import { expect, test, storedEntries, type Booth } from "./fixtures";
import { installFakeSpeech } from "./fake-speech";

// Test switch for the recognizer event log: app.js reads window.__debug before the page loads.
declare global {
  interface Window {
    __pwDebugLog?: string[];
    __debug?: (event: string) => void;
  }
}

const readPhrases = (page: Page) => page.evaluate(() => window.__pwPhrases ?? []);
const readStarts = (page: Page) => page.evaluate(() => window.__pwStarts ?? 0);

/** Puts hints on the first card so the kiosk constructs phrases on every session. */
async function putHints(booth: Booth): Promise<void> {
  const cfg = await booth.config();
  const res = await booth.putConfig({
    title: cfg.title,
    cards: cfg.cards.map((card, i) => (i === 0 ? { ...card, hints: ["seal", "coaster"] } : card)),
  });
  expect(res.ok).toBe(true);
}

/** Opens the kiosk on the second card's question (id "didnt"). */
async function openAsk(page: Page, booth: Booth): Promise<void> {
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("2");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
}

test("[speech] card hints are constructed with boost 3 on every session", async ({ page, booth }) => {
  await putHints(booth);
  await installFakeSpeech(page, { scripted: false });
  await openAsk(page, booth);
  await page.keyboard.down("Space");
  await expect
    .poll(() => readPhrases(page))
    .toEqual([
      { text: "seal", boost: 3 },
      { text: "coaster", boost: 3 },
    ]);
  await page.keyboard.up("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  await page.keyboard.down("Space");
  await expect
    .poll(() => readPhrases(page))
    .toEqual([
      { text: "seal", boost: 3 },
      { text: "coaster", boost: 3 },
      { text: "seal", boost: 3 },
      { text: "coaster", boost: 3 },
    ]);
  await expect.poll(() => readStarts(page)).toBe(2);
  await page.keyboard.up("Space");
});

test("[speech] rejected hints do not prevent recognition", async ({ page, booth }) => {
  await putHints(booth);
  await installFakeSpeech(page, { rejectPhrases: true, scripted: false });
  await openAsk(page, booth);
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  // The phrase constructor throws on the first hint; recognition must still run.
  await expect.poll(() => readPhrases(page)).toEqual([{ text: "seal", boost: 3 }]);
  await page.evaluate(() => window.__pwRec!.speak("ride the seal"));
  await expect(page.locator("#live")).toHaveText("ride the seal");
  await page.keyboard.up("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "didnt", question: "What didn't work, or got in the way?", text: "ride the seal" }]);
});

test("[speech] Chrome ending a session on silence while SPACE is held starts one replacement and keeps the words", async ({ page, booth }) => {
  await installFakeSpeech(page, { scripted: false });
  await openAsk(page, booth);
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.evaluate(() => window.__pwRec!.speak("first thought"));
  await expect(page.locator("#live")).toHaveText("first thought");
  // Chrome ends the session on its own while the key is still down: exactly one replacement starts.
  await page.evaluate(() => window.__pwRec!.end());
  await expect(page.locator("#said")).toHaveText("first thought");
  await expect.poll(() => readStarts(page)).toBe(2);
  await expect.poll(() => page.evaluate(() => (window.__pwInstances ?? []).length)).toBe(2);
  // A late result from the ended recognizer is ignored.
  await page.evaluate(() => window.__pwInstances![0].emit(true, "stale words"));
  await expect(page.locator("#said")).toHaveText("first thought");
  await expect(page.locator("#live")).toHaveText("");
  // The replacement session's words join the kept ones into one answer.
  await page.evaluate(() => window.__pwRec!.speak("second thought"));
  await page.keyboard.up("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "didnt", question: "What didn't work, or got in the way?", text: "first thought second thought" }]);
  await expect.poll(() => readStarts(page)).toBe(2);
});

test("[speech] results from a cleared recognizer are ignored", async ({ page, booth }) => {
  await installFakeSpeech(page, { scripted: false });
  await openAsk(page, booth);
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("draft words"));
  await expect(page.locator("#live")).toHaveText("draft words");
  await page.keyboard.press("Escape");
  await expect(page.locator("#said")).toHaveText("");
  await expect(page.locator("#live")).toHaveText("");
  await expect(page.locator("#placeholder")).toBeVisible();
  await page.keyboard.up("Space");
  // The aborted recognizer delivers a late result; the cleared talker ignores it.
  await page.evaluate(() => window.__pwInstances![0].emit(true, "late words"));
  await expect(page.locator("#said")).toHaveText("");
  await expect(page.locator("#live")).toHaveText("");
  await expect(page.locator("#placeholder")).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/has-text/);
  // ENTER with nothing said sends nothing.
  await page.keyboard.press("Enter");
  await expect(page.locator("#bar")).toHaveClass(/nudge/);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
});

const SHOWN_ERRORS = [
  ["not-allowed", "The microphone is blocked. Please tell the person at the booth."],
  ["audio-capture", "No microphone found. Please tell the person at the booth."],
  ["language-not-supported", "Speech model missing. Please tell the person at the booth."],
] as const;

for (const [error, message] of SHOWN_ERRORS) {
  test(`[speech] ${error} shows its documented kiosk message`, async ({ page, booth }) => {
    await installFakeSpeech(page, { error, scripted: false });
    await openAsk(page, booth);
    await page.keyboard.down("Space");
    await expect(page.locator("body")).toHaveAttribute("data-mic", "error");
    await expect(page.locator("#error")).toBeVisible();
    await expect(page.locator("#error")).toHaveText(message);
    await page.keyboard.up("Space");
  });
}

const SUPPRESSED_ERRORS = ["no-speech", "aborted"] as const;

for (const error of SUPPRESSED_ERRORS) {
  test(`[speech] ${error} error is suppressed`, async ({ page, booth }) => {
    await page.addInitScript(() => {
      const log: string[] = [];
      window.__pwDebugLog = log;
      window.__debug = (event: string) => {
        log.push(event);
      };
    });
    await installFakeSpeech(page, { error, scripted: false });
    await openAsk(page, booth);
    await page.keyboard.down("Space");
    // The recognizer really reports the error...
    await expect.poll(() => page.evaluate(() => window.__pwDebugLog ?? [])).toContain(`error ${error}`);
    // ...and the kiosk stays listening with no error message.
    await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
    await expect(page.locator("#error")).toBeHidden();
    await page.keyboard.up("Space");
  });
}

test("[speech] start() throwing shows an error instead of an uncaught pageerror", async ({ page, booth }) => {
  await installFakeSpeech(page, { startThrow: true, scripted: false });
  await openAsk(page, booth);
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "error");
  await expect(page.locator("#error")).toBeVisible();
  await expect(page.locator("#error")).toHaveText("Speech error: Error: fake start failed");
  await page.keyboard.up("Space");
});

test("[speech] settled() caps a never-ending stop at about 3 s so ENTER still saves the heard text", async ({ page, booth }) => {
  await installFakeSpeech(page, { endDelay: null, scripted: false });
  await openAsk(page, booth);
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("heard words"));
  await expect(page.locator("#live")).toHaveText("heard words");
  await page.keyboard.up("Space");
  // endDelay: null means the recognizer never ends; the kiosk stays "finishing".
  await expect(page.locator("body")).toHaveAttribute("data-mic", "finishing");
  const started = Date.now();
  await page.keyboard.press("Enter");
  await expect.poll(() => storedEntries(booth), { timeout: 15_000 }).toEqual([{ ts: expect.any(String), card: "didnt", question: "What didn't work, or got in the way?", text: "heard words" }]);
  const elapsed = Date.now() - started;
  expect(elapsed, "ENTER waits for the settled() cap, not forever").toBeGreaterThan(2000);
  expect(elapsed).toBeLessThan(9000);
});
