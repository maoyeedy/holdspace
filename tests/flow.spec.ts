import { expect, test } from "./fixtures";
import { installFakeSpeech } from "./fake-speech";
import { storedEntries } from "./fixtures";

test("[rapid-enter] repeated ENTER posts one answer even while the response is in flight", async ({ page, booth }) => {
  let posts = 0;
  await page.route("**/api/feedback", async (route) => {
    posts++;
    await new Promise((r) => setTimeout(r, 400)); // hold each response so the sends would overlap
    await route.continue();
  });
  await installFakeSpeech(page, { transcript: "one answer only" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("one answer only");
  // Rapid, repeated ENTER: one permanent answer, not one per press.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "one answer only" }]);
  expect(posts).toBe(1);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
});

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

test("[send-hold] a hold during an in-flight send waits for a fresh key press", async ({ page, booth }) => {
  await page.clock.install();
  let posts = 0;
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((ok) => (releaseFirst = ok));
  await page.route("**/api/feedback", async (route) => {
    posts++;
    if (posts === 1) await firstGate;
    await route.continue();
  });
  await installFakeSpeech(page, { scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("first answer"));
  await page.keyboard.up("Space");
  await page.clock.runFor(200);
  await expect(page.locator("#said")).toHaveText("first answer");
  await page.keyboard.press("Enter");
  await expect.poll(() => posts).toBe(1);
  await page.keyboard.down("Space");
  const startsDuring = await page.evaluate(() => {
    window.__pwRec?.speak("second answer");
    return window.__pwStarts ?? 0;
  });
  await page.keyboard.up("Space");
  await page.clock.runFor(200);
  releaseFirst();
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "first answer" }]);
  expect(startsDuring).toBe(1);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  // A fresh hold after the save still works and its words are not cleared by the old send.
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("second answer"));
  await page.keyboard.up("Space");
  await page.clock.runFor(200);
  await page.keyboard.press("Enter");
  await expect
    .poll(() => storedEntries(booth))
    .toEqual([
      { ts: expect.any(String), card: "worked", question: "What worked for you?", text: "first answer" },
      { ts: expect.any(String), card: "worked", question: "What worked for you?", text: "second answer" },
    ]);
});

test("[send-hold-repeat] SPACE held across a send cannot repeat into the next screen", async ({ page, booth }) => {
  await page.clock.install();
  let posts = 0;
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((ok) => (releaseFirst = ok));
  await page.route("**/api/feedback", async (route) => {
    posts++;
    if (posts === 1) await firstGate;
    await route.continue();
  });
  await installFakeSpeech(page, { scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("first answer"));
  await page.keyboard.up("Space");
  await page.clock.runFor(200);
  await page.keyboard.press("Enter");
  await expect.poll(() => posts).toBe(1);
  await page.keyboard.down("Space"); // blocked while the send is in flight; keep it held
  releaseFirst();
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  const repeated = await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", repeat: true, cancelable: true }));
    return { starts: window.__pwStarts ?? 0, screen: document.body.dataset.screen, holding: document.body.classList.contains("holding") };
  });
  expect(repeated).toEqual({ starts: 1, screen: "sent", holding: false });
  await page.keyboard.up("Space");
  // Key-up rearms SPACE: a genuinely fresh press still starts the next session.
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(2);
  await page.keyboard.up("Space");
  await page.clock.runFor(200);
});

test("[idle-hold] an old idle reset cannot clear a hold made during its save", async ({ page, booth }) => {
  await page.clock.install();
  let posts = 0;
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((ok) => (releaseFirst = ok));
  await page.route("**/api/feedback", async (route) => {
    posts++;
    if (posts === 1) await firstGate;
    await route.continue();
  });
  await installFakeSpeech(page, { scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("forgotten answer"));
  await page.keyboard.up("Space");
  await page.clock.runFor(200);
  await page.clock.fastForward(61_000);
  await expect.poll(() => posts).toBe(1);
  await page.keyboard.down("Space");
  const startsDuring = await page.evaluate(() => {
    window.__pwRec?.speak("next answer");
    return window.__pwStarts ?? 0;
  });
  await page.keyboard.up("Space");
  await page.clock.runFor(200);
  releaseFirst();
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "forgotten answer", unsent: true }]);
  expect(startsDuring).toBe(1);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  // Once the old save and reset finish, a fresh hold keeps its own words.
  await page.keyboard.press("1");
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("next answer"));
  await page.keyboard.up("Space");
  await page.clock.runFor(200);
  await page.keyboard.press("Enter");
  await expect
    .poll(() => storedEntries(booth))
    .toEqual([
      { ts: expect.any(String), card: "worked", question: "What worked for you?", text: "forgotten answer", unsent: true },
      { ts: expect.any(String), card: "worked", question: "What worked for you?", text: "next answer" },
    ]);
});
