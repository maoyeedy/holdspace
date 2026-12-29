import { expect, test, storedEntries } from "./fixtures";
import { installFakeSpeech } from "./fake-speech";

// Ported modes (growing, pinned, click, hidden, early, stale) plus kiosk scenarios the old
// e2e never covered. Long/crowded layout lives in layout.spec.ts.

test("[growing] two holds keep both thoughts with no chatter and no repetition", async ({ page, booth }) => {
  await installFakeSpeech(page, { mode: "growing" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  // Chatter before the key: no session is open, so nobody hears it.
  await page.evaluate(() => window.__pwRec?.speak("someone chatting"));
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(0);
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.evaluate(() => window.__pwRec!.speak("first thought"));
  await expect(page.locator("#live")).toHaveText("first");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("first thought");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  // Second hold opens a fresh session: the first hold's words are not repeated.
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("second thought"));
  await expect(page.locator("#live")).toHaveText("second");
  await expect(page.locator("#said")).toHaveText("first thought");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("first thought second thought");
  await expect.poll(() => page.evaluate(() => window.__pwStarts ?? 0)).toBe(2);
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "first thought second thought" }]);
});

for (const [label, query] of [
  ["index", "?card=2"],
  ["id", "?card=didnt"],
] as const) {
  test(`[pinned] by ${label}: two sends in a row stay on the question`, async ({ page, booth }) => {
    await installFakeSpeech(page, { transcript: "let me ride the coaster" });
    await page.goto(`${booth.url}/${query}`);
    await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
    await expect(page.locator("#question")).toHaveText("What didn't work, or got in the way?");
    for (let round = 0; round < 2; round++) {
      await page.keyboard.down("Space");
      await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
      await page.keyboard.up("Space");
      await expect(page.locator("#said")).toHaveText("let me ride the coaster");
      await page.keyboard.press("Enter");
      await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
      await expect(page.locator("#placeholder")).toHaveText("Sent -- thank you! Hold SPACE to say more.");
    }
    await expect
      .poll(() => storedEntries(booth))
      .toEqual([
        { ts: expect.any(String), card: "didnt", question: "What didn't work, or got in the way?", text: "let me ride the coaster" },
        { ts: expect.any(String), card: "didnt", question: "What didn't work, or got in the way?", text: "let me ride the coaster" },
      ]);
  });
}

test("[click] the on-screen keys work with a mouse: hold, pointer drift with capture, no focus steal", async ({ page, booth }) => {
  await installFakeSpeech(page, { transcript: "tap tap seal", interim: "tap tap" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.locator(".card").first().click();
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  const box = await page.locator("#k-talk").boundingBox();
  if (!box) throw new Error("#k-talk has no box");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(page.locator("body")).toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  // Drift off the key while holding: pointer capture keeps the hold and the release.
  await page.mouse.move(x + 200, y - 150);
  await expect(page.locator("body")).toHaveClass(/holding/);
  await page.mouse.up();
  await expect(page.locator("body")).not.toHaveClass(/holding/);
  await expect(page.locator("#said")).toHaveText("tap tap seal");
  // The on-screen keys never take focus, so the physical keys keep going to the page.
  const keyFocused = () => page.evaluate(() => ["k-talk", "k-send", "k-clear"].includes(document.activeElement?.id ?? ""));
  expect(await keyFocused()).toBe(false);
  await page.locator("#k-send").click();
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  expect(await keyFocused()).toBe(false);
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "tap tap seal" }]);
});

test("[hidden] a hidden page counts as a key release and does not restart the session", async ({ page, booth }) => {
  await installFakeSpeech(page, { mode: "growing" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.evaluate(() => window.__pwRec!.speak("words said while held"));
  await expect(page.locator("#live")).toHaveText("words said while");
  await page.evaluate(() => {
    Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => true });
    Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator("body")).not.toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  await expect(page.locator("#said")).toHaveText("words said while held");
  // The session ended and no replacement started while the page stayed hidden.
  expect(await page.evaluate(() => window.__pwRec!.stops)).toBeGreaterThanOrEqual(1);
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(1);
  await page.keyboard.up("Space");
});

test("[blur] a lost window counts as a key release and does not restart the session", async ({ page, booth }) => {
  await installFakeSpeech(page, { mode: "growing" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.evaluate(() => window.__pwRec!.speak("words said while held"));
  await expect(page.locator("#live")).toHaveText("words said while");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.locator("body")).not.toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  await expect(page.locator("#said")).toHaveText("words said while held");
  expect(await page.evaluate(() => window.__pwRec!.stops)).toBeGreaterThanOrEqual(1);
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(1);
  await page.keyboard.up("Space");
});

test("[early] talk before the key and between holds never lands in the answer", async ({ page, booth }) => {
  await installFakeSpeech(page, { mode: "early" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  // No session is open before the key: pre-key talk cannot be heard, even with a late final result.
  expect(await page.evaluate(() => window.__pwSay!("someone chatting", 500))).toBe(false);
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(0);
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  // Words said while held are kept even when their final result lands late.
  await page.evaluate(() => window.__pwSay!("ride the seal", 500));
  await expect(page.locator("#live")).toHaveText("ride the seal");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("ride the seal");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  // Between holds the session is closed: more chatter cannot land either.
  expect(await page.evaluate(() => window.__pwSay!("chatter between holds", 100))).toBe(false);
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "ride the seal" }]);
});

test("[stale] a removed card keeps its question and answer, then the kiosk reloads when idle", async ({ page, booth }) => {
  await installFakeSpeech(page, { transcript: "old card still counts" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  // The setup page removes the card this kiosk is answering.
  const cfg = await booth.config();
  const res = await booth.putConfig({ title: cfg.title, cards: cfg.cards.slice(1) });
  expect(res.ok).toBe(true);
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("old card still counts");
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  // The answer is kept with the card id and question this kiosk showed, though the config changed.
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "old card still counts" }]);
  // Once nobody is mid-answer, the config poll reloads the kiosk to the new config.
  await expect(page.locator(".card")).toHaveCount(2, { timeout: 20_000 });
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await expect(page.locator(".card").first()).toContainText("What didn't");
});

test("[empty-enter] ENTER with nothing said nudges and sends nothing", async ({ page, booth }) => {
  const posts: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/api/feedback") posts.push(req.url());
  });
  await installFakeSpeech(page, { scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.press("Enter");
  await expect(page.locator("#bar")).toHaveClass(/nudge/);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  expect(posts).toEqual([]);
  expect(await storedEntries(booth)).toEqual([]);
});

test("[draft] release without ENTER keeps the draft and Escape clears it", async ({ page, booth }) => {
  await installFakeSpeech(page, { transcript: "keep this draft" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("keep this draft");
  // No ENTER: nothing is posted or stored.
  expect(await storedEntries(booth)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#said")).toHaveText("");
  await expect(page.locator("#placeholder")).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/has-text/);
  expect(await storedEntries(booth)).toEqual([]);
});

test("[send-failure] a failed save shows an error and keeps the draft", async ({ page, booth }) => {
  await page.route("**/api/feedback", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "disk on fire" }) }));
  await installFakeSpeech(page, { transcript: "this will not save" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("this will not save");
  await page.keyboard.press("Enter");
  await expect(page.locator("#error")).toBeVisible();
  await expect(page.locator("#error")).toContainText("Could not save (disk on fire)");
  // The draft is retained and the kiosk stays on the question.
  await expect(page.locator("#said")).toHaveText("this will not save");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  expect(await storedEntries(booth)).toEqual([]);
});

test("[esc-held] ESC while SPACE is held with no words releases the session and the key visuals before going home", async ({ page, booth }) => {
  await installFakeSpeech(page, { mode: "growing", scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.keyboard.press("Escape");
  // The session is released, the holding and mic visuals reset, and the stand goes home.
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await expect(page.locator("body")).not.toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  expect(await page.evaluate(() => window.__pwRec!.stops)).toBeGreaterThanOrEqual(1);
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(1);
  await page.keyboard.up("Space");
  // The next ask shows no stale listening key, and a fresh hold works.
  await page.keyboard.press("2");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await expect(page.locator("body")).not.toHaveClass(/holding/);
  await expect(page.locator("body")).not.toHaveAttribute("data-mic", "listening");
  await expect(page.locator(".talk-live")).toBeHidden();
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.keyboard.up("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
});

test("[esc-held-words] ESC clears a held draft and SPACE repeat cannot restore the old hold", async ({ page, booth }) => {
  await installFakeSpeech(page, { mode: "growing", scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.evaluate(() => window.__pwRec!.speak("draft words"));
  await expect(page.locator("#live")).toHaveText("draft");
  await page.keyboard.press("Escape");
  await expect(page.locator("#said")).toHaveText("");
  await expect(page.locator("body")).not.toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", repeat: true, cancelable: true })));
  await expect(page.locator("body")).not.toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(1);
  await page.keyboard.up("Space");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(2);
  await page.keyboard.up("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
});

test("[esc-pointer] ESC during a pointer hold does not block the next SPACE", async ({ page, booth }) => {
  await installFakeSpeech(page, { mode: "growing", scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  const box = await page.locator("#k-talk").boundingBox();
  if (!box) throw new Error("#k-talk has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.evaluate(() => window.__pwRec!.speak("pointer draft"));
  await page.keyboard.press("Escape");
  await expect(page.locator("#said")).toHaveText("");
  await expect(page.locator("body")).not.toHaveClass(/holding/);
  await page.mouse.up();
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(2);
  await page.keyboard.up("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
});

test("[send-failure-status] a non-JSON error response shows the HTTP status instead of a parser message", async ({ page, booth }) => {
  await page.route("**/api/feedback", (route) => route.fulfill({ status: 500, contentType: "text/html", body: "<h1>Bad gateway</h1>" }));
  await installFakeSpeech(page, { transcript: "this will not save" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("this will not save");
  await page.keyboard.press("Enter");
  await expect(page.locator("#error")).toBeVisible();
  await expect(page.locator("#error")).toContainText("500");
  // The draft is retained and the kiosk stays on the question.
  await expect(page.locator("#said")).toHaveText("this will not save");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  expect(await storedEntries(booth)).toEqual([]);
});

test("[send-retry] an explicit ENTER retries a failed save once and clears the error", async ({ page, booth }) => {
  let posts = 0;
  await page.route("**/api/feedback", async (route) => {
    posts++;
    if (posts === 1) return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "disk on fire" }) });
    return route.continue();
  });
  await installFakeSpeech(page, { transcript: "retry this answer" });
  await page.goto(`${booth.url}/?card=worked`);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("retry this answer");
  await page.keyboard.press("Enter");
  await expect(page.locator("#error")).toBeVisible();
  expect(posts).toBe(1);
  expect(await storedEntries(booth)).toEqual([]);
  await page.keyboard.press("Enter");
  await expect(page.locator("#error")).toBeHidden();
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "retry this answer" }]);
  expect(posts).toBe(2);
});

test("[send-failure-idle] a failed ENTER keeps the draft without an automatic idle retry", async ({ page, booth }) => {
  await page.clock.install();
  let posts = 0;
  await page.route("**/api/feedback", (route) => {
    posts++;
    return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "disk on fire" }) });
  });
  await installFakeSpeech(page, { transcript: "keep this draft" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("keep this draft");
  await page.keyboard.press("Enter");
  await expect(page.locator("#error").first()).toBeVisible();
  expect(posts).toBe(1);
  await page.clock.fastForward(61_000);
  await page.clock.runFor(1000);
  expect(posts).toBe(1);
  expect(await storedEntries(booth)).toEqual([]);
  await expect(page.locator("#said")).toHaveText("keep this draft");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
});

test("[sent-keys] on the sent screen SPACE returns to the same question holding and another key goes home", async ({ page, booth }) => {
  await installFakeSpeech(page, { transcript: "first answer" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("first answer");
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  // SPACE: back to the same question, listening for more.
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await expect(page.locator("#question")).toHaveText("What worked for you?");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await expect(page.locator("body")).toHaveClass(/holding/);
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("first answer");
  // ENTER sends again; another key on the sent screen goes home.
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  await page.keyboard.press("a");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await expect
    .poll(() => storedEntries(booth))
    .toEqual([
      { ts: expect.any(String), card: "worked", question: "What worked for you?", text: "first answer" },
      { ts: expect.any(String), card: "worked", question: "What worked for you?", text: "first answer" },
    ]);
});

test("[sent-auto] the sent screen returns home on its own", async ({ page, booth }) => {
  await installFakeSpeech(page, { transcript: "one answer" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toHaveText("one answer");
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "sent");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick", { timeout: 10_000 });
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "one answer" }]);
});

test("[single-card] one card skips the picker", async ({ page, booth }) => {
  const cfg = await booth.config();
  const res = await booth.putConfig({ title: cfg.title, cards: [cfg.cards[0]] });
  expect(res.ok).toBe(true);
  await installFakeSpeech(page, { scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await expect(page.locator("#card-name")).toHaveText("What worked");
  await expect(page.locator("#question")).toHaveText("What worked for you?");
});

test("[idle-unsent] a forgotten draft is saved as unsent after an idle minute", async ({ page, booth }) => {
  await page.clock.install();
  await installFakeSpeech(page, { transcript: "a forgotten thought" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.clock.runFor(200); // the fake's scripted interim lands
  await expect(page.locator("#live")).toHaveText("let me ride");
  await page.keyboard.up("Space");
  await page.clock.runFor(200); // the fake's stop() ends
  await expect(page.locator("#said")).toHaveText("a forgotten thought");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  expect(await storedEntries(booth)).toEqual([]);
  // A minute idle: the draft is saved marked unsent and the stand resets.
  await page.clock.fastForward(61_000);
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "a forgotten thought", unsent: true }]);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
});

test("[idle-save-failure] a failed idle unsent save shows the error and keeps the draft", async ({ page, booth }) => {
  await page.clock.install();
  await page.route("**/api/feedback", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "disk on fire" }) }));
  await installFakeSpeech(page, { transcript: "a forgotten thought" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.clock.runFor(200); // the fake's scripted interim lands
  await expect(page.locator("#live")).toHaveText("let me ride");
  await page.keyboard.up("Space");
  await page.clock.runFor(200); // the fake's stop() ends
  await expect(page.locator("#said")).toHaveText("a forgotten thought");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  expect(await storedEntries(booth)).toEqual([]);
  // A minute idle: the unsent save fails -- the error shows, the draft and the ask screen stay.
  await page.clock.fastForward(61_000);
  await expect(page.locator("#error")).toBeVisible();
  await expect(page.locator("#error")).toContainText("Could not save (disk on fire)");
  await expect(page.locator("#said")).toHaveText("a forgotten thought");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  expect(await storedEntries(booth)).toEqual([]);
});

test("[idle-during-send] the idle minute cannot save over a send that is still in flight", async ({ page, booth }) => {
  await page.clock.install();
  let posts = 0;
  await page.route("**/api/feedback", async (route) => {
    posts++;
    await new Promise((r) => setTimeout(r, 400)); // keep the send in flight across the idle minute
    await route.continue();
  });
  await installFakeSpeech(page, { transcript: "sent before the minute" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.clock.runFor(200); // the fake's scripted interim lands
  await page.keyboard.up("Space");
  await page.clock.runFor(200); // the fake's stop() ends
  await expect(page.locator("#said")).toHaveText("sent before the minute");
  await page.keyboard.press("Enter"); // the send starts; its response is still in flight
  await page.clock.fastForward(61_000); // the idle minute passes mid-send
  await expect.poll(() => storedEntries(booth)).toEqual([{ ts: expect.any(String), card: "worked", question: "What worked for you?", text: "sent before the minute" }]);
  expect(posts).toBe(1);
});

test("[config-reload] config changes reload only when nobody is mid-answer", async ({ page, booth }) => {
  await page.clock.install();
  await installFakeSpeech(page, { transcript: "held words" });
  let configGets = 0;
  page.on("request", (req) => {
    if (req.method() === "GET" && new URL(req.url()).pathname === "/api/config") configGets++;
  });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveAttribute("data-mic", "listening");
  await page.clock.runFor(200); // scripted interim lands: words on screen while holding
  await expect(page.locator("#live")).toHaveText("let me ride");
  const cfg = await booth.config();
  const res = await booth.putConfig({ title: "A new title", cards: cfg.cards });
  expect(res.ok).toBe(true);
  // While holding: the config poll sees the change but does not reload.
  const getsBeforeHold = configGets;
  await page.clock.fastForward(6_000);
  await expect.poll(() => configGets).toBeGreaterThan(getsBeforeHold);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await expect(page.locator("body")).toHaveClass(/holding/);
  // Release: the draft stays, and a poll with words on screen still does not reload.
  await page.keyboard.up("Space");
  await page.clock.runFor(200); // stop() ends: the words are committed
  await expect(page.locator("#said")).toHaveText("held words");
  const getsBeforeText = configGets;
  await page.clock.fastForward(6_000);
  await expect.poll(() => configGets).toBeGreaterThan(getsBeforeText);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await expect(page.locator("#said")).toHaveText("held words");
  // Clear the draft: now idle, the next poll reloads to the new config.
  await page.keyboard.press("Escape");
  await expect(page.locator("#said")).toHaveText("");
  const getsBeforeIdle = configGets;
  await page.clock.fastForward(6_000);
  await expect(page.locator("#title")).toHaveText("A new title", { timeout: 15_000 });
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  expect(configGets).toBeGreaterThan(getsBeforeIdle);
});

test("[config-offline] a failed config poll keeps the draft and a later idle poll reloads", async ({ page, booth }) => {
  await page.clock.install();
  await installFakeSpeech(page, { transcript: "held words" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await page.keyboard.down("Space");
  await page.clock.runFor(200);
  await page.keyboard.up("Space");
  await page.clock.runFor(200);
  await expect(page.locator("#said")).toHaveText("held words");
  let failedPolls = 0;
  page.on("requestfailed", (req) => {
    if (new URL(req.url()).pathname === "/api/config") failedPolls++;
  });
  await page.route("**/api/config", (route) => route.abort("internetdisconnected"));
  const cfg = await booth.config();
  const res = await booth.putConfig({ title: "Recovered title", cards: cfg.cards });
  expect(res.ok).toBe(true);
  await page.clock.fastForward(6_000);
  await expect.poll(() => failedPolls).toBeGreaterThan(0);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await expect(page.locator("#said")).toHaveText("held words");
  await page.keyboard.press("Escape");
  await expect(page.locator("#said")).toHaveText("");
  await page.unroute("**/api/config");
  await page.clock.fastForward(6_000);
  await expect(page.locator("#title")).toHaveText("Recovered title", { timeout: 15_000 });
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
});

test("[pointer-cancel] cancelling an on-screen hold releases once and the later mouse-up is harmless", async ({ page, booth }) => {
  await installFakeSpeech(page, { mode: "growing" });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  const box = await page.locator("#k-talk").boundingBox();
  if (!box) throw new Error("#k-talk has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator("body")).toHaveClass(/holding/);
  await page.evaluate(() => window.__pwRec!.speak("held words"));
  await expect(page.locator("#live")).toHaveText("held");
  await page.locator("#k-talk").dispatchEvent("pointercancel", { pointerId: 1, pointerType: "mouse" });
  await expect(page.locator("body")).not.toHaveClass(/holding/);
  await expect(page.locator("body")).toHaveAttribute("data-mic", "idle");
  await expect(page.locator("#said")).toHaveText("held words");
  expect(await page.evaluate(() => window.__pwRec!.stops)).toBe(1);
  await page.mouse.up();
  expect(await page.evaluate(() => window.__pwRec!.stops)).toBe(1);
  expect(await page.evaluate(() => window.__pwStarts ?? 0)).toBe(1);
});
