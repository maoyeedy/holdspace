import { expect, test } from "./fixtures";
import { installFakeSpeech } from "./fake-speech";
import { storedEntries } from "./fixtures";

test("[flow] ENTER immediately after release waits for the final words", async ({ page, booth }) => {
  await installFakeSpeech(page, { transcript: "let me ride the coaster" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("2");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.keyboard.up("Space");
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  await expect
    .poll(() => storedEntries(booth))
    .toEqual([
      {
        ts: expect.any(String),
        card: "didnt",
        question: "What didn't work, or got in the way?",
        text: "let me ride the coaster",
      },
    ]);
});
