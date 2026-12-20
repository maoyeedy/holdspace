import { expect, test } from "./fixtures";
import { installFakeSpeech, type FakeSpeechOptions } from "./fake-speech";

const oldChrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const edge = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0";

for (const [tag, userAgent] of [
  ["old-browser", oldChrome],
  ["edge", edge],
] as const) {
  test(`[${tag}] an unsupported browser gets one setup sentence and no recognizer`, async ({ page, booth }) => {
    await installFakeSpeech(page, { userAgent });
    await page.goto(booth.url);
    await expect(page.locator("body")).toHaveAttribute("data-screen", "setup");
    await expect(page.locator("#setup-msg")).toHaveText("This stand needs Google Chrome 142 or newer.");
    await expect(page.locator("#setup-btn")).toBeHidden();
    await page.keyboard.press("Space");
    expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(0);
  });
}

for (const [tag, options, message, buttonVisible] of [
  ["unavailable", { status: "unavailable" }, "Chrome cannot run its en-US speech model on this computer.", false],
  ["downloading", { status: "downloading" }, "The en-US speech model is not on this computer yet.", true],
] as const satisfies readonly [string, FakeSpeechOptions, string, boolean][]) {
  test(`[${tag}] model status ${tag} shows the correct setup action`, async ({ page, booth }) => {
    await installFakeSpeech(page, options);
    await page.goto(booth.url);
    await expect(page.locator("body")).toHaveAttribute("data-screen", "setup");
    await expect(page.locator("#setup-msg")).toHaveText(message);
    await expect(page.locator("#setup-btn")).toBeVisible({ visible: buttonVisible });
    await page.keyboard.press("Space");
    expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(0);
  });
}

test("[install-failure] a failed model download keeps the setup screen and explains the fix", async ({ page, booth }) => {
  await installFakeSpeech(page, { status: "downloadable", installResult: false });
  await page.goto(booth.url);
  await expect(page.locator("#setup-btn")).toBeVisible();
  await page.locator("#setup-btn").click();
  await expect(page.locator("#setup-msg")).toHaveText("Download failed. Check the network and try again.");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "setup");
});

test("[install-success] a successful model download reloads into the kiosk", async ({ page, booth }) => {
  await installFakeSpeech(page, { status: "downloadable", installResult: true, scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("#setup-btn")).toBeVisible();
  await page.locator("#setup-btn").click();
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await expect(page.locator(".card")).toHaveCount(3);
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(0);
});
