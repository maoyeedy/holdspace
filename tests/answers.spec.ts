import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, test } from "./fixtures";

const SETUP = "/setup";
// One poll interval plus slack for page load, but less than two intervals, so advancing the
// clock fires the 5 s /api/entries poll exactly once (a second fire would be a harmless no-op).
const ONE_POLL = 8000;

declare global {
  interface Window {
    __pwHidden?: boolean;
  }
}

test("[answers] empty state shows the hint and hides the CSV link", async ({ page, booth }) => {
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator("#empty")).toBeVisible();
  await expect(page.locator("#empty")).toContainText("No answers yet.");
  await expect(page.locator("#csv")).toBeHidden();
  await expect(page.locator("#count")).toHaveText("");
  await expect(page.locator("#answers .answer")).toHaveCount(0);
});

test("[answers] legacy game entries and unsent badges render", async ({ page, booth }) => {
  // Seeded straight into the JSONL: a legacy entry calls the card `game` and carries no `card` key.
  const legacy = {
    ts: "2026-11-02T09:00:00.000Z",
    game: "didnt",
    question: "What didn't work, or got in the way?",
    text: "the jump felt stiff",
    unsent: true,
  };
  const modern = {
    ts: "2026-11-02T10:00:00.000Z",
    card: "worked",
    question: "What worked for you?",
    text: "the seal level",
  };
  await writeFile(join(booth.dir, "answers.jsonl"), `${JSON.stringify(legacy)}\n${JSON.stringify(modern)}\n`);
  await page.goto(`${booth.url}${SETUP}`);
  const answers = page.locator("#answers .answer");
  await expect(answers).toHaveCount(2);
  // Newest first: the modern entry on top, no unsent badge.
  await expect(answers.nth(0).locator(".a-text")).toHaveText("the seal level");
  await expect(answers.nth(0).locator(".a-card")).toHaveText("What worked");
  await expect(answers.nth(0).locator(".a-unsent")).toBeHidden();
  // The legacy entry reads its card from `game` and shows the unsent badge.
  await expect(answers.nth(1).locator(".a-card")).toHaveText("What didn't");
  await expect(answers.nth(1).locator(".a-text")).toHaveText("the jump felt stiff");
  await expect(answers.nth(1).locator(".a-unsent")).toBeVisible();
  await expect(answers.nth(1).locator(".a-unsent")).toHaveText("not sent");
  await expect(answers.nth(1)).toHaveClass(/unsent/);
});

test("[answers] an answer for a removed card keeps its id and question", async ({ page, booth }) => {
  const entry = { ts: "2026-11-02T10:00:00.000Z", card: "removed", question: "Old question?", text: "keep me" };
  await writeFile(join(booth.dir, "answers.jsonl"), `${JSON.stringify(entry)}\n`);
  await page.goto(`${booth.url}${SETUP}`);
  const answer = page.locator("#answers .answer").first();
  await expect(answer.locator(".a-card")).toHaveText("removed");
  await expect(answer.locator(".a-card")).toHaveAttribute("title", "Old question?");
  await expect(answer.locator(".a-text")).toHaveText("keep me");
});

test("[answers] a polled answer is prepended while the existing node and the focused editor survive", async ({ page, booth }) => {
  const first = await booth.postFeedback({ card: "didnt", text: "first answer" });
  expect(first.ok).toBe(true);
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  const answers = page.locator("#answers .answer");
  await expect(answers).toHaveCount(1);
  await page.clock.pauseAt(Date.now() + 100);
  // Mark the existing answer node and focus a card editor: a re-render would lose both.
  await answers.first().evaluate((el) => el.setAttribute("data-pw-keep", "yes"));
  const editor = page.locator(".s-card").first().getByLabel("Card name", { exact: true });
  await editor.focus();
  const second = await booth.postFeedback({ card: "worked", text: "second answer" });
  expect(second.ok).toBe(true);
  await page.clock.runFor(ONE_POLL);
  await expect(answers).toHaveCount(2);
  await expect(answers.nth(0).locator(".a-text")).toHaveText("second answer");
  await expect(answers.nth(1)).toHaveAttribute("data-pw-keep", "yes");
  await expect(answers.nth(1).locator(".a-text")).toHaveText("first answer");
  await expect(page.locator("#count")).toHaveText("2");
  await expect(page.locator("#empty")).toBeHidden();
  await expect(page.locator("#csv")).toBeVisible();
  await expect(editor).toBeFocused();
});

test("[answers] hidden-tab polling skips and visibility restore picks up the answer", async ({ page, booth }) => {
  await page.addInitScript(() => {
    window.__pwHidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => window.__pwHidden === true,
    });
  });
  let hits = 0;
  await page.route("**/api/entries", async (route) => {
    hits++;
    await route.continue();
  });
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator("#empty")).toBeVisible();
  await expect.poll(() => hits).toBe(1);
  await page.clock.pauseAt(Date.now() + 100);
  const posted = await booth.postFeedback({ card: "idea", text: "while hidden" });
  expect(posted.ok).toBe(true);
  await page.evaluate(() => {
    window.__pwHidden = true;
  });
  await page.clock.runFor(ONE_POLL);
  // The hidden tab skips the poll: no request went out and no answer appeared.
  expect(hits).toBe(1);
  await expect(page.locator("#answers .answer")).toHaveCount(0);
  await expect(page.locator("#empty")).toBeVisible();
  await page.evaluate(() => {
    window.__pwHidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator("#answers .answer")).toHaveCount(1);
  await expect(page.locator("#answers .answer .a-text")).toHaveText("while hidden");
  await expect(page.locator("#empty")).toBeHidden();
  await expect(page.locator("#count")).toHaveText("1");
  await expect(page.locator("#csv")).toBeVisible();
  await expect.poll(() => hits).toBe(2);
});

test("[answers] a failed entries poll shows the running error and recovery clears it", async ({ page, booth }) => {
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator("#status")).toHaveText("Saves as you type");
  await page.clock.pauseAt(Date.now() + 100);
  await page.route("**/api/entries", (route) => route.abort());
  await page.clock.runFor(ONE_POLL);
  await expect(page.locator("#status")).toHaveText("holdspace is not running");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  await expect(page.locator("#empty")).toBeVisible();
  const posted = await booth.postFeedback({ card: "worked", text: "after the outage" });
  expect(posted.ok).toBe(true);
  await page.unroute("**/api/entries");
  await page.clock.runFor(ONE_POLL);
  await expect(page.locator("#status")).toHaveText("Saves as you type");
  await expect(page.locator("#status")).not.toHaveClass(/bad/);
  await expect(page.locator("#answers .answer")).toHaveCount(1);
  await expect(page.locator("#answers .answer .a-text")).toHaveText("after the outage");
  await expect(page.locator("#count")).toHaveText("1");
  await expect(page.locator("#csv")).toBeVisible();
});

test("[answers] Download CSV waits for the download event with exact quoted bytes", async ({ page, booth }) => {
  // The text carries a quote, a comma and a newline; toEntry would flatten the newline, so the
  // JSONL is seeded directly to exercise the CSV quoting contract.
  const entry = {
    ts: "2026-11-02T10:00:00.000Z",
    card: "didnt",
    question: "What didn't work, or got in the way?",
    text: 'say "hi", then\nleave',
    unsent: true,
  };
  await writeFile(join(booth.dir, "answers.jsonl"), `${JSON.stringify(entry)}\n`);
  await page.goto(`${booth.url}${SETUP}`);
  const csv = page.locator("#csv");
  await expect(csv).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), csv.click()]);
  expect(download.suggestedFilename()).toBe("answers.csv");
  const path = await download.path();
  if (path === null) throw new Error("download has no local path");
  const expected = "ts,card,question,text,unsent\n" + '"2026-11-02T10:00:00.000Z","didnt","What didn\'t work, or got in the way?","say ""hi"", then\nleave","yes"\n';
  expect(await readFile(path, "utf8")).toBe(expected);
});

test("[answers] Download CSV prefixes formula-like cells but preserves raw JSONL", async ({ page, booth }) => {
  const entry = {
    ts: "2026-11-02T10:00:00.000Z",
    card: "=card",
    question: "+question",
    text: "@SUM(1,1)",
  };
  const raw = `${JSON.stringify(entry)}\n`;
  const dataFile = join(booth.dir, "answers.jsonl");
  await writeFile(dataFile, raw);
  await page.goto(`${booth.url}${SETUP}`);
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#csv").click()]);
  const path = await download.path();
  if (path === null) throw new Error("download has no local path");
  const expected = "ts,card,question,text,unsent\n" + '"2026-11-02T10:00:00.000Z","\t=card","\t+question","\t@SUM(1,1)",""\n';
  expect(await readFile(path, "utf8")).toBe(expected);
  expect(await readFile(dataFile, "utf8")).toBe(raw);
});

test("[answers] wide setup places cards left of answers and a narrow viewport stacks answers below", async ({ page, booth }) => {
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  const cardsBox = await page.locator("#cards").boundingBox();
  const answersBox = await page.locator(".answers").boundingBox();
  if (!cardsBox || !answersBox) throw new Error("layout boxes missing");
  expect(cardsBox.x).toBeLessThan(answersBox.x);
  expect(cardsBox.x + cardsBox.width).toBeLessThanOrEqual(answersBox.x);
  await page.setViewportSize({ width: 500, height: 720 });
  const stackedCards = await page.locator("#cards").boundingBox();
  const stackedAnswers = await page.locator(".answers").boundingBox();
  if (!stackedCards || !stackedAnswers) throw new Error("stacked layout boxes missing");
  expect(stackedAnswers.y).toBeGreaterThanOrEqual(stackedCards.y + stackedCards.height);
});

test("[answers] polls do not stack while one is in flight", async ({ page, booth }) => {
  let hits = 0;
  let releaseSecond!: () => void;
  const secondGate = new Promise<void>((ok) => (releaseSecond = ok));
  await page.route("**/api/entries", async (route) => {
    hits++;
    if (hits === 2) await secondGate; // hold the interval poll before it reaches the server
    await route.continue();
  });
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect.poll(() => hits).toBe(1); // the initial poll
  await page.clock.pauseAt(Date.now() + 100);
  await page.clock.runFor(ONE_POLL);
  await expect.poll(() => hits).toBe(2); // the interval poll is now in flight, held at the gate
  const posted = await booth.postFeedback({ card: "worked", text: "during the flight" });
  expect(posted.ok).toBe(true);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.clock.runFor(ONE_POLL);
  await delay(500); // let any overlapping poll reach the route
  expect(hits).toBe(2); // the guard skips polls while one is in flight
  await expect(page.locator("#answers .answer")).toHaveCount(0); // nothing new was rendered
  releaseSecond();
  await expect(page.locator("#answers .answer")).toHaveCount(1); // the held poll completes and shows the answer
  await page.clock.runFor(ONE_POLL);
  await expect.poll(() => hits).toBeGreaterThanOrEqual(3); // polling resumes once the in-flight poll settles
});

test("[answers] a 400 or malformed entries poll keeps the last good answers without uncaught errors", async ({ page, booth }) => {
  const entry = { ts: "2026-11-02T10:00:00.000Z", card: "worked", question: "What worked for you?", text: "keep me" };
  await writeFile(join(booth.dir, "answers.jsonl"), `${JSON.stringify(entry)}\n`);
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  const answers = page.locator("#answers .answer");
  await expect(answers).toHaveCount(1);
  await page.clock.pauseAt(Date.now() + 100);
  let mode = "error";
  await page.route("**/api/entries", (route) =>
    mode === "error"
      ? route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "boom" }) })
      : route.fulfill({ status: 200, contentType: "application/json", body: "not json{" }),
  );
  await page.clock.runFor(ONE_POLL);
  await expect(answers).toHaveCount(1);
  await expect(answers.first().locator(".a-text")).toHaveText("keep me");
  await expect(page.locator("#count")).toHaveText("1");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  await expect(page.locator("#status")).toContainText("Could not read answers: boom");
  mode = "malformed";
  await page.clock.runFor(ONE_POLL);
  await expect(answers).toHaveCount(1);
  await expect(answers.first().locator(".a-text")).toHaveText("keep me");
  await expect(page.locator("#count")).toHaveText("1");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  await expect(page.locator("#status")).toContainText("Could not read answers");
  await page.unroute("**/api/entries");
  await page.clock.runFor(ONE_POLL);
  await expect(page.locator("#status")).toHaveText("Saves as you type");
  await expect(page.locator("#status")).not.toHaveClass(/bad/);
});

test("[answers] a poll failure and its recovery leave a red save failure alone while the edit is unsaved", async ({ page, booth }) => {
  const before = await booth.config();
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  await page.clock.pauseAt(Date.now() + 100);
  await page.route("**/api/config", (route) => (route.request().method() === "PUT" ? route.abort("internetdisconnected") : route.continue()));
  await page.locator("#title").fill("Offline title");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveText("Not saved: holdspace is not running");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  await page.route("**/api/entries", (route) => route.abort());
  await page.clock.runFor(ONE_POLL);
  // The poll failure must not overwrite the red save failure.
  await expect(page.locator("#status")).toHaveText("Not saved: holdspace is not running");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  await page.unroute("**/api/entries");
  await page.clock.runFor(ONE_POLL);
  // The poll recovery must not clear it either: the edit is still unsaved.
  await expect(page.locator("#status")).toHaveText("Not saved: holdspace is not running");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  expect((await booth.config()).title).toBe(before.title);
  await page.unroute("**/api/config");
  await page.locator("#title").fill("Recovered title");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveText("Saved");
  expect((await booth.config()).title).toBe("Recovered title");
});

test("[answers] an autosave updates answer card labels without rebuilding the list", async ({ page, booth }) => {
  const entry = { ts: "2026-11-02T10:00:00.000Z", card: "worked", question: "What worked for you?", text: "keep me" };
  await writeFile(join(booth.dir, "answers.jsonl"), `${JSON.stringify(entry)}\n`);
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  const answers = page.locator("#answers .answer");
  await expect(answers).toHaveCount(1);
  await expect(answers.first().locator(".a-card")).toHaveText("What worked");
  await page.clock.pauseAt(Date.now() + 100);
  // Mark the existing answer node: a re-render would lose the marker.
  await answers.first().evaluate((el) => el.setAttribute("data-pw-keep", "yes"));
  await page.locator(".s-card").first().locator(".name").fill("Renamed card");
  await expect(page.locator("#status")).toHaveText("Saving...");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveText("Saved");
  // The label follows the renamed card, but the existing node is not rebuilt.
  await expect(answers).toHaveCount(1);
  await expect(answers.first()).toHaveAttribute("data-pw-keep", "yes");
  await expect(answers.first().locator(".a-card")).toHaveText("Renamed card");
});

test("[answers] a shrunk answers file is an error that keeps the last good list, and a restored prefix recovers by prepending only true additions", async ({ page, booth }) => {
  const first = { ts: "2026-11-02T09:00:00.000Z", card: "worked", question: "What worked for you?", text: "keep me" };
  const second = { ts: "2026-11-02T10:00:00.000Z", card: "didnt", question: "What didn't work, or got in the way?", text: "also keep me" };
  const file = join(booth.dir, "answers.jsonl");
  await writeFile(file, `${JSON.stringify(first)}\n${JSON.stringify(second)}\n`);
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  const answers = page.locator("#answers .answer");
  await expect(answers).toHaveCount(2);
  await page.clock.pauseAt(Date.now() + 100);
  // Mark the oldest node: an error keeps the last good DOM instead of rebuilding the list.
  await answers.nth(1).evaluate((el) => el.setAttribute("data-pw-keep", "yes"));
  // The file shrinks: the newest line is gone.
  await writeFile(file, `${JSON.stringify(first)}\n`);
  await page.clock.runFor(ONE_POLL);
  await expect(page.locator("#status")).toHaveClass(/bad/);
  await expect(page.locator("#status")).toContainText("Could not read answers");
  await expect(answers).toHaveCount(2);
  await expect(answers.nth(1)).toHaveAttribute("data-pw-keep", "yes");
  await expect(answers.nth(1).locator(".a-text")).toHaveText("keep me");
  await expect(page.locator("#count")).toHaveText("2");
  // The original prefix returns with one true addition: recover and prepend only that addition.
  const third = { ts: "2026-11-02T11:00:00.000Z", card: "idea", question: "If you could change one thing, what would it be?", text: "new answer" };
  await writeFile(file, `${JSON.stringify(first)}\n${JSON.stringify(second)}\n${JSON.stringify(third)}\n`);
  await page.clock.runFor(ONE_POLL);
  await expect(page.locator("#status")).toHaveText("Saves as you type");
  await expect(page.locator("#status")).not.toHaveClass(/bad/);
  await expect(answers).toHaveCount(3);
  await expect(answers.nth(0).locator(".a-text")).toHaveText("new answer");
  await expect(answers.nth(2)).toHaveAttribute("data-pw-keep", "yes");
  await expect(page.locator("#count")).toHaveText("3");
});

test("[answers] a same-length edit to a rendered entry is an error and the last good list stays", async ({ page, booth }) => {
  const first = { ts: "2026-11-02T09:00:00.000Z", card: "worked", question: "What worked for you?", text: "keep me" };
  const second = { ts: "2026-11-02T10:00:00.000Z", card: "didnt", question: "What didn't work, or got in the way?", text: "also keep me" };
  const file = join(booth.dir, "answers.jsonl");
  await writeFile(file, `${JSON.stringify(first)}\n${JSON.stringify(second)}\n`);
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  const answers = page.locator("#answers .answer");
  await expect(answers).toHaveCount(2);
  await page.clock.pauseAt(Date.now() + 100);
  await answers.first().evaluate((el) => el.setAttribute("data-pw-keep", "yes"));
  // Same number of lines, but the newest entry's text changed on disk.
  await writeFile(file, `${JSON.stringify(first)}\n${JSON.stringify({ ...second, text: "edited on disk" })}\n`);
  await page.clock.runFor(ONE_POLL);
  await expect(page.locator("#status")).toHaveClass(/bad/);
  await expect(page.locator("#status")).toContainText("Could not read answers");
  await expect(answers).toHaveCount(2);
  await expect(answers.first()).toHaveAttribute("data-pw-keep", "yes");
  await expect(answers.first().locator(".a-text")).toHaveText("also keep me");
  await expect(page.locator("#count")).toHaveText("2");
  // The original prefix returns with a true addition: recover and prepend only it.
  const third = { ts: "2026-11-02T11:00:00.000Z", card: "idea", question: "If you could change one thing, what would it be?", text: "new answer" };
  await writeFile(file, `${JSON.stringify(first)}\n${JSON.stringify(second)}\n${JSON.stringify(third)}\n`);
  await page.clock.runFor(ONE_POLL);
  await expect(page.locator("#status")).toHaveText("Saves as you type");
  await expect(page.locator("#status")).not.toHaveClass(/bad/);
  await expect(answers).toHaveCount(3);
  await expect(answers.nth(0).locator(".a-text")).toHaveText("new answer");
  await expect(answers.nth(1)).toHaveAttribute("data-pw-keep", "yes");
  await expect(page.locator("#count")).toHaveText("3");
});

test("[answers] a changed answers prefix leaves a red save failure owning the status", async ({ page, booth }) => {
  const before = await booth.config();
  const entry = { ts: "2026-11-02T10:00:00.000Z", card: "worked", question: "What worked for you?", text: "keep me" };
  const file = join(booth.dir, "answers.jsonl");
  await writeFile(file, `${JSON.stringify(entry)}\n`);
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator("#answers .answer")).toHaveCount(1);
  await page.clock.pauseAt(Date.now() + 100);
  await page.route("**/api/config", (route) => (route.request().method() === "PUT" ? route.abort("internetdisconnected") : route.continue()));
  await page.locator("#title").fill("Offline title");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveText("Not saved: holdspace is not running");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  // The answers file is emptied while the save failure owns the status.
  await writeFile(file, "");
  await page.clock.runFor(ONE_POLL);
  await expect(page.locator("#status")).toHaveText("Not saved: holdspace is not running");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  await expect(page.locator("#answers .answer")).toHaveCount(1);
  expect((await booth.config()).title).toBe(before.title);
});
