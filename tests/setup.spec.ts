import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Route } from "@playwright/test";
import { expect, test } from "./fixtures";

const SETUP = "/setup";

test("[setup] the page shows the event title and its cards", async ({ page, booth }) => {
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator("#title")).toHaveValue("Tell us what you think");
  await expect(page.locator("#event")).toHaveText("Tell us what you think");
  await expect(page.locator("#status")).toHaveText("Saves as you type");
  const cards = page.locator(".s-card");
  await expect(cards).toHaveCount(3);
  const expected = [
    { num: "1", name: "What worked", question: "What worked for you?" },
    { num: "2", name: "What didn't", question: "What didn't work, or got in the way?" },
    { num: "3", name: "One idea", question: "If you could change one thing, what would it be?" },
  ];
  for (const [i, card] of expected.entries()) {
    await expect(cards.nth(i).locator(".num")).toHaveText(card.num);
    await expect(cards.nth(i).getByLabel("Card name", { exact: true })).toHaveValue(card.name);
    await expect(cards.nth(i).getByLabel("Question", { exact: true })).toHaveValue(card.question);
  }
});

test("[setup] edits autosave with Saving... then Saved and the GET config reflects them", async ({ page, booth }) => {
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  await page.clock.pauseAt(Date.now() + 10_000);
  await page.locator("#title").fill("Spring Jam");
  await page.locator(".s-card").first().locator(".hints").fill("seal, coaster");
  await expect(page.locator("#status")).toHaveText("Saving...");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveText("Saved");
  const cfg = await booth.config();
  expect(cfg.title).toBe("Spring Jam");
  expect(cfg.cards.map((c) => c.id)).toEqual(["worked", "didnt", "idea"]);
  expect(cfg.cards[0].hints).toEqual(["seal", "coaster"]);
});

test("[setup] a failed save stays red and the next edit recovers", async ({ page, booth }) => {
  const before = await booth.config();
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  await page.clock.pauseAt(Date.now() + 10_000);
  await page.route("**/api/config", (route) => (route.request().method() === "PUT" ? route.abort("internetdisconnected") : route.continue()));
  await page.locator("#title").fill("Offline title");
  await expect(page.locator("#status")).toHaveText("Saving...");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveText("Not saved: holdspace is not running");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  expect((await booth.config()).title).toBe(before.title);
  await page.unroute("**/api/config");
  await page.locator("#title").fill("Recovered title");
  await expect(page.locator("#status")).toHaveText("Saving...");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveText("Saved");
  await expect(page.locator("#status")).not.toHaveClass(/bad/);
  expect((await booth.config()).title).toBe("Recovered title");
});

test("[setup] an incomplete card shows its pending message and is not saved", async ({ page, booth }) => {
  const before = await booth.config();
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  await page.clock.pauseAt(Date.now() + 10_000);
  await page.getByRole("button", { name: "+ Add card", exact: true }).click();
  const card = page.locator(".s-card").nth(3);
  const pending = card.locator(".pending");
  await expect(pending).toHaveText("Add a name and a question to show it on the booth.");
  await expect(pending).toBeVisible();
  await card.getByLabel("Card name", { exact: true }).fill("Music");
  await expect(pending).toHaveText("Add a question to show it on the booth.");
  await card.getByLabel("Question", { exact: true }).fill("How did the music feel?");
  await expect(pending).toBeHidden();
  await card.getByLabel("Card name", { exact: true }).fill("");
  await expect(pending).toHaveText("Add a name to show it on the booth.");
  await expect(page.locator("#status")).toHaveText("Saving...");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveText("Saved");
  expect(await booth.config()).toEqual(before);
});

test("[setup] clearing the only complete card refuses to save an empty booth", async ({ page, booth }) => {
  const cfg = await booth.config();
  const res = await booth.putConfig({ title: cfg.title, cards: [cfg.cards[0]] });
  expect(res.ok).toBe(true);
  const before = await booth.config();
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(1);
  await page.clock.pauseAt(Date.now() + 10_000);
  const card = page.locator(".s-card").first();
  await expect(card.getByRole("button", { name: "Remove card", exact: true })).toBeHidden();
  await card.getByLabel("Card name", { exact: true }).fill("");
  await card.getByLabel("Question", { exact: true }).fill("");
  await expect(page.locator("#status")).toHaveText("Saving...");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveText("Not saved: the booth needs a card with a name and a question");
  await expect(page.locator("#status")).toHaveClass(/bad/);
  expect(await booth.config()).toEqual(before);
});

test("[setup] cards can be added up to 8 and the add button hides at 8", async ({ page, booth }) => {
  await page.goto(`${booth.url}${SETUP}`);
  const cards = page.locator(".s-card");
  await expect(cards).toHaveCount(3);
  const add = page.getByRole("button", { name: "+ Add card", exact: true, includeHidden: true });
  for (let count = 4; count <= 8; count++) {
    await add.click();
    await expect(cards).toHaveCount(count);
  }
  await expect(cards.nth(7).locator(".num")).toHaveText("8");
  await expect(add).toBeHidden();
});

test("[setup] a card can be removed through the UI", async ({ page, booth }) => {
  await page.goto(`${booth.url}${SETUP}`);
  const cards = page.locator(".s-card");
  await expect(cards).toHaveCount(3);
  await cards.nth(1).getByRole("button", { name: "Remove card", exact: true }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.locator("#status")).toHaveText("Saved");
  const cfg = await booth.config();
  expect(cfg.cards.map((c) => c.id)).toEqual(["worked", "idea"]);
  expect(cfg.cards.map((c) => c.name)).toEqual(["What worked", "One idea"]);
});

test("[setup] a new card keeps the id the server gave it on a second edit", async ({ page, booth }) => {
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  await page.getByRole("button", { name: "+ Add card", exact: true }).click();
  const card = page.locator(".s-card").nth(3);
  await card.getByLabel("Card name", { exact: true }).fill("Music");
  await card.getByLabel("Question", { exact: true }).fill("How did the music feel?");
  await expect(page.locator("#status")).toHaveText("Saved");
  const created = (await booth.config()).cards.find((c) => c.name === "Music");
  if (!created) throw new Error("new card missing from the config");
  await card.getByLabel("Question", { exact: true }).fill("What did the music make you feel?");
  await expect(page.locator("#status")).toHaveText("Saved");
  const cfg = await booth.config();
  expect(cfg.cards).toHaveLength(4);
  expect(cfg.cards.filter((c) => c.id === created.id)).toHaveLength(1);
  expect(cfg.cards.find((c) => c.id === created.id)?.question).toBe("What did the music make you feel?");
});

test("[setup] two identical new cards get distinct ids and a second save stays Saved", async ({ page, booth }) => {
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  const add = page.getByRole("button", { name: "+ Add card", exact: true });
  await add.click();
  await add.click();
  const cards = page.locator(".s-card");
  await expect(cards).toHaveCount(5);
  for (const i of [3, 4]) {
    await cards.nth(i).getByLabel("Card name", { exact: true }).fill("Music");
    await cards.nth(i).getByLabel("Question", { exact: true }).fill("How did the music feel?");
  }
  await expect(page.locator("#status")).toHaveText("Saved");
  const music = (await booth.config()).cards.filter((c) => c.name === "Music");
  expect(music).toHaveLength(2);
  expect(music[0].id).not.toBe(music[1].id);
  await expect(cards.nth(3).locator(".solo")).toHaveAttribute("href", "/?card=music");
  await expect(cards.nth(4).locator(".solo")).toHaveAttribute("href", "/?card=music-2");
  await page.locator("#title").fill("Second title");
  await expect(page.locator("#status")).toHaveText("Saved");
  const saved = await booth.config();
  expect(saved.title).toBe("Second title");
  expect(saved.cards.filter((c) => c.name === "Music").map((c) => c.id)).toEqual(["music", "music-2"]);
});

test("[setup] a removed card id found only in entries is never reused by a new card with the same name", async ({ page, booth }) => {
  const cfg = await booth.config();
  const put = await booth.putConfig({
    title: cfg.title,
    cards: [
      { id: "music", name: "Music", question: "How did the music feel?", color: "#4f7d4b", hints: [] },
      { id: "worked", name: "What worked", question: "What worked for you?", color: "#d9534a", hints: [] },
    ],
  });
  expect(put.ok).toBe(true);
  const posted = await booth.postFeedback({ card: "music", question: "How did the music feel?", text: "great songs" });
  expect(posted.ok).toBe(true);

  await page.goto(`${booth.url}${SETUP}`);
  const cards = page.locator(".s-card");
  await expect(cards).toHaveCount(2);
  await cards.nth(0).getByRole("button", { name: "Remove card", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(page.locator("#status")).toHaveText("Saved");
  expect((await booth.config()).cards.map((c) => c.id)).toEqual(["worked"]);
  expect((await booth.entries()).map((e) => e.card)).toEqual(["music"]);

  await page.getByRole("button", { name: "+ Add card", exact: true }).click();
  const fresh = cards.nth(1);
  await fresh.getByLabel("Card name", { exact: true }).fill("Music");
  await fresh.getByLabel("Question", { exact: true }).fill("How did the music feel?");
  await expect(page.locator("#status")).toHaveText("Saved");
  const after = (await booth.config()).cards;
  expect(after).toHaveLength(2);
  const added = after.find((c) => c.name === "Music");
  if (!added) throw new Error("new card missing from the config");
  expect(added.id).toBe("music-2");
});

test("[setup] the first edit writes booth.toml.bak with the original bytes and a second edit does not overwrite it", async ({ page, booth }) => {
  const configPath = join(booth.dir, "booth.toml");
  const original = await readFile(configPath);
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  await page.locator("#title").fill("First edit");
  await expect(page.locator("#status")).toHaveText("Saved");
  expect((await readFile(`${configPath}.bak`)).equals(original)).toBe(true);
  await page.locator("#title").fill("Second edit");
  await expect(page.locator("#status")).toHaveText("Saved");
  expect((await readFile(`${configPath}.bak`)).equals(original)).toBe(true);
  expect((await booth.config()).title).toBe("Second edit");
});

test("[setup] the API rejects 9 cards and leaves the config unchanged", async ({ booth }) => {
  const before = await booth.config();
  const configPath = join(booth.dir, "booth.toml");
  const beforeText = await readFile(configPath, "utf8");
  const cards = Array.from({ length: 9 }, (_, i) => ({
    id: `card-${i + 1}`,
    name: `Card ${i + 1}`,
    question: `Question ${i + 1}?`,
    color: "#4f7d4b",
    hints: [],
  }));
  const res = await booth.putConfig({ title: before.title, cards });
  expect(res.status).toBe(400);
  const body = (await res.json()) as { error?: unknown };
  expect(typeof body.error).toBe("string");
  expect(await booth.config()).toEqual(before);
  expect(await readFile(configPath, "utf8")).toBe(beforeText);
});

test("[setup] saves are serialized: an edit during a save waits, the latest edit wins and the server id reaches the new card", async ({ page, booth }) => {
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  await page.clock.pauseAt(Date.now() + 100);
  let hits = 0;
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((ok) => (releaseFirst = ok));
  await page.route("**/api/config", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    hits++;
    if (hits === 1) await firstGate; // hold the first save's request before it reaches the server
    await route.continue();
  });
  await page.getByRole("button", { name: "+ Add card", exact: true }).click();
  const card = page.locator(".s-card").nth(3);
  await card.getByLabel("Card name", { exact: true }).fill("Music");
  await card.getByLabel("Question", { exact: true }).fill("How did the music feel?");
  await page.locator("#title").fill("First title");
  await page.clock.runFor(500);
  await expect.poll(() => hits).toBe(1); // the first save is in flight, held at the gate
  await page.locator("#title").fill("Second title");
  await page.clock.runFor(500);
  await delay(500); // let any overlapping request reach the route
  expect(hits).toBe(1); // the newer edit waits: no second save starts while one is in flight
  releaseFirst();
  // The first response arrives while the newer edit is unsaved: its id still reaches the card,
  // but the stale response cannot claim Saved or replace the newer state.
  await expect(card.locator(".solo")).toHaveAttribute("href", "/?card=music");
  await expect(page.locator("#status")).toHaveText("Saving...");
  await expect(page.locator("#status")).not.toHaveClass(/bad/);
  await page.clock.runFor(500); // the waiting save goes out with the card's new id
  await expect(page.locator("#status")).toHaveText("Saved");
  const cfg = await booth.config();
  expect(cfg.title).toBe("Second title");
  const music = cfg.cards.filter((c) => c.name === "Music");
  expect(music).toHaveLength(1);
  expect(music[0].id).toBe("music");
  await expect(card.locator(".solo")).toHaveAttribute("href", `/?card=${music[0].id}`);
});

test("[setup] a non-JSON save response shows a red Not saved instead of an unhandled rejection", async ({ page, booth }) => {
  const before = await booth.config();
  await page.clock.install();
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  await page.clock.pauseAt(Date.now() + 100);
  await page.route("**/api/config", (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 200, contentType: "text/html", body: "<html>not json</html>" }) : route.continue()));
  await page.locator("#title").fill("Broken title");
  await expect(page.locator("#status")).toHaveText("Saving...");
  await page.clock.runFor(500);
  await expect(page.locator("#status")).toHaveClass(/bad/);
  await expect(page.locator("#status")).toContainText("Not saved");
  expect((await booth.config()).title).toBe(before.title);
});

test("[setup] a response before the next debounce cannot claim Saved for a newer edit", async ({ page, booth }) => {
  const setup = (await (await fetch(`${booth.url}/api/setup`)).json()) as BoothSetupResponse;
  await page.goto(`${booth.url}${SETUP}`);
  await expect(page.locator(".s-card")).toHaveCount(3);
  let hits = 0;
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((ok) => (releaseFirst = ok));
  await page.route("**/api/config", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    hits++;
    if (hits === 1) {
      await firstGate;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...setup, cfg: { ...setup.cfg, title: "First title" } }),
      });
    }
    return route.continue();
  });
  await page.locator("#title").fill("First title");
  await expect.poll(() => hits).toBe(1);
  await page.locator("#title").fill("Second title");
  const responded = page.waitForResponse((res) => res.request().method() === "PUT" && new URL(res.url()).pathname === "/api/config");
  releaseFirst();
  await (await responded).finished();
  await delay(50);
  const afterFirst = await page.locator("#status").textContent();
  await expect(page.locator("#status")).toHaveText("Saved");
  expect(afterFirst).toBe("Saving...");
  expect((await booth.config()).title).toBe("Second title");
});

test("[setup] an HTTP save error keeps the server's actionable message", async ({ page, booth }) => {
  await page.route("**/api/config", (route) =>
    route.request().method() === "PUT" ? route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "at most 8 cards" }) }) : route.continue(),
  );
  await page.goto(`${booth.url}${SETUP}`);
  await page.locator("#title").fill("Too many cards");
  await expect(page.locator("#status")).toHaveText("Not saved: at most 8 cards");
  await expect(page.locator("#status")).toHaveClass(/bad/);
});

test("[setup] an unreadable initial /api/setup shows the red status and arms no polling", async ({ page, booth }) => {
  await page.clock.install();
  let entriesHits = 0;
  await page.route("**/api/entries", (route) => {
    entriesHits++;
    return route.continue();
  });
  const modes: [string, (route: Route) => unknown][] = [
    ["a network failure", (route) => route.abort()],
    ["an HTTP error", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "boom" }) })],
    ["malformed JSON", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<html>not json</html>" })],
    ["an invalid response shape", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) })],
  ];
  for (const [name, respond] of modes) {
    await page.unroute("**/api/setup");
    await page.route("**/api/setup", respond);
    await page.goto(`${booth.url}${SETUP}`);
    // The red status shows instead of a blank page or an uncaught rejection (the page fixture
    // fails the test on any uncaught browser error).
    await expect(page.locator("#status"), name).toHaveClass(/bad/);
    await expect(page.locator("#status"), name).not.toHaveText("Saves as you type");
    // Past one 5 s poll interval: no entries poll was armed.
    await page.clock.runFor(8000);
    expect(entriesHits, name).toBe(0);
  }
});
