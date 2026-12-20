import { setTimeout as delay } from "node:timers/promises";
import { expect, test } from "./fixtures";
import { installFakeSpeech } from "./fake-speech";

test("[selftest] an available model loads the card hints and the voice test", async ({ page, booth }) => {
  const cfg = await booth.config();
  const res = await booth.putConfig({
    title: cfg.title,
    cards: cfg.cards.map((card) => ({ ...card, hints: ["seal", "coaster"] })),
  });
  expect(res.ok).toBe(true);
  await installFakeSpeech(page, { scripted: false });
  await page.goto(`${booth.url}/selftest.html`);
  await expect(page.locator("#model")).toHaveText("en-US: available");
  await expect(page.locator("#api")).toContainText("Google Chrome");
  await page.keyboard.down("Space");
  await expect(page.locator("#mic")).toHaveText("listening");
  await page.evaluate(() => window.__pwRec!.speak("ride the seal"));
  await expect(page.locator("#live")).toHaveText("ride the seal");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("ride the seal");
  await expect(page.locator("#lag")).not.toHaveText("-");
  await expect
    .poll(() => page.evaluate(() => window.__pwPhrases!))
    .toEqual([
      { text: "seal", boost: 3 },
      { text: "coaster", boost: 3 },
      { text: "seal", boost: 3 },
      { text: "coaster", boost: 3 },
      { text: "seal", boost: 3 },
      { text: "coaster", boost: 3 },
    ]);
});

test("[selftest-blur] a lost window releases the voice test and keeps its words", async ({ page, booth }) => {
  await installFakeSpeech(page, { scripted: false });
  await page.goto(`${booth.url}/selftest.html`);
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("keep these words"));
  await expect(page.locator("#live")).toHaveText("keep these words");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.locator("#mic")).toHaveText("idle");
  await expect(page.locator("#said")).toHaveText("keep these words");
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(1);
  await page.keyboard.up("Space");
});

test("[selftest-sample-error] a missing sample shows a failed score instead of an uncaught rejection", async ({ page, booth }) => {
  await page.route("**/sample.wav", (route) => route.abort());
  await installFakeSpeech(page, { scripted: false });
  await page.goto(`${booth.url}/selftest.html`);
  await page.locator("#sample-btn").click();
  await expect(page.locator("#score")).toHaveText("fail");
  await expect(page.locator("#score")).toHaveClass(/fail/);
  await expect(page.locator("#heard")).toContainText("sample failed");
});

test("[selftest-sample-error] no recognizer shows a failed score instead of an uncaught rejection", async ({ page, booth }) => {
  await installFakeSpeech(page, { scripted: false });
  await page.addInitScript(() => Object.defineProperty(window, "SpeechRecognition", { value: undefined }));
  await page.goto(`${booth.url}/selftest.html`);
  await page.locator("#sample-btn").click();
  await expect(page.locator("#score")).toHaveText("fail");
  await expect(page.locator("#heard")).toContainText("sample failed");
});

test("[selftest-install-error] a false install result does not reload the page", async ({ page, booth }) => {
  await installFakeSpeech(page, { status: "downloadable", installResult: false });
  await page.goto(`${booth.url}/selftest.html`);
  let navigations = 0;
  page.on("framenavigated", () => navigations++);
  await page.locator("#setup-btn").click();
  await expect(page.locator("#log")).toContainText("install -> false");
  await delay(100);
  expect(navigations).toBe(0);
});

test("[selftest-install-error] a rejected install is logged instead of an uncaught rejection", async ({ page, booth }) => {
  await installFakeSpeech(page, { status: "downloadable", installThrow: true });
  await page.goto(`${booth.url}/selftest.html`);
  await page.locator("#setup-btn").click();
  await expect(page.locator("#log")).toContainText("fake install failed");
  await expect(page.locator("#model")).toHaveText("en-US: downloadable");
});
