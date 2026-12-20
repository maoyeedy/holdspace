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
