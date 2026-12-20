import type { Page } from "@playwright/test";
import { expect, test, storedEntries } from "./fixtures";
import { installFakeSpeech } from "./fake-speech";

async function cardsFit(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>(".card")];
    return (
      cards.length === 8 &&
      cards.every((card) => {
        const rect = card.getBoundingClientRect();
        const name = card.querySelector<HTMLElement>(":scope > span")!;
        const key = card.querySelector("kbd")!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(name);
        const text = range.getBoundingClientRect();
        const apart = text.top >= key.bottom || text.left >= key.right;
        return rect.bottom <= innerHeight && rect.right <= innerWidth && apart && text.bottom <= rect.bottom && text.right <= rect.right;
      }) &&
      Number.parseFloat(getComputedStyle(cards[0]).fontSize) >= 12
    );
  });
}

async function questionFits(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const question = document.getElementById("question")!.getBoundingClientRect();
    const keys = document.querySelector(".keys")!.getBoundingClientRect();
    return document.getElementById("card-name")!.textContent!.startsWith("7 ") && question.bottom <= keys.top && keys.bottom <= innerHeight;
  });
}

test("[long] a long answer keeps the keys and newest words in view, and Escape sends nothing", async ({ page, booth }) => {
  await installFakeSpeech(page, { mode: "growing", scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await page.keyboard.press("1");
  await page.keyboard.down("Space");
  await expect.poll(() => page.evaluate(() => Boolean(window.__pwRec))).toBe(true);
  await page.evaluate((text) => window.__pwRec!.speak(text), "the seal could not dive ".repeat(60) + "LASTWORD");
  await expect(page.locator("#live")).toContainText("the seal could not dive");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const bar = document.getElementById("bar")!;
        const box = bar.getBoundingClientRect();
        const keys = document.querySelector(".keys")!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(document.querySelector(".words")!);
        const last = [...range.getClientRects()].at(-1)!;
        return keys.bottom <= innerHeight && keys.top >= box.bottom - 1 && last.bottom <= box.bottom + 1 && last.top >= box.top && Math.abs(bar.scrollTop + bar.clientHeight - bar.scrollHeight) <= 2;
      }),
    )
    .toBe(true);
  await page.keyboard.up("Space");
  await expect(page.locator("#said")).toContainText("LASTWORD");
  await page.keyboard.press("Escape");
  await expect(page.locator("#said")).toHaveText("");
  expect(await storedEntries(booth)).toEqual([]);
});

test("[crowded] eight long names and a long question fit every common screen and resize", async ({ page, booth }) => {
  const cfg = await booth.config();
  const long = "The extraordinarily long-winded working title of a student game, part two";
  const question = "What did you think about the controls, the music, the story and the art, and would you play it again at home with friends? ".repeat(2);
  const res = await booth.putConfig({
    title: cfg.title,
    cards: Array.from({ length: 8 }, (_, i) => ({ id: `card-${i + 1}`, name: `${i} ${long}`, question, color: "#557a4a", hints: [] })),
  });
  expect(res.ok).toBe(true);
  await installFakeSpeech(page, { scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  for (const [width, height] of [
    [1920, 1080],
    [1366, 768],
    [1280, 720],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => cardsFit(page)).toBe(true);
    await page.keyboard.press("8");
    await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
    await expect.poll(() => questionFits(page)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  }
});

test("[card-layout] two, three, four and eight cards keep their grid and digit keys on screen", async ({ page, booth }) => {
  const cfg = await booth.config();
  await installFakeSpeech(page, { scripted: false });
  for (const count of [2, 3, 4, 8]) {
    const res = await booth.putConfig({
      title: cfg.title,
      cards: Array.from({ length: count }, (_, i) => ({ id: `card-${i + 1}`, name: `Card ${i + 1}`, question: `Question ${i + 1}?`, color: "#4f7d4b", hints: [] })),
    });
    expect(res.ok).toBe(true);
    await page.goto(booth.url);
    await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
    await expect(page.locator(".card")).toHaveCount(count);
    await expect(page.locator(".card kbd")).toHaveText(Array.from({ length: count }, (_, i) => String(i + 1)));
    expect(
      await page.locator("#cards").evaluate((el) => ({
        cols: getComputedStyle(el).gridTemplateColumns.split(" ").length,
        rows: el.style.getPropertyValue("--rows"),
        fits: [...el.querySelectorAll<HTMLElement>(".card")].every((card) => {
          const rect = card.getBoundingClientRect();
          return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
        }),
      })),
    ).toEqual({ cols: Math.min(count, 4), rows: String(Math.ceil(count / 4)), fits: true });
  }
});

test("[kiosk-semantics] the kiosk has no text box and exposes its keys and live log", async ({ page, booth }) => {
  await installFakeSpeech(page, { scripted: false });
  await page.goto(booth.url);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "pick");
  await expect(page.locator("input, textarea, select")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /What worked/ })).toBeVisible();
  await page.keyboard.press("1");
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  await expect(page.locator("#bar")).toHaveAttribute("role", "log");
  await expect(page.locator("#bar")).toHaveAttribute("aria-live", "polite");
  await expect(page.getByRole("button", { name: "Hold to talk" })).toHaveAttribute("tabindex", "-1");
  await expect(page.locator(".keys button")).toHaveCount(3);
  expect(await page.locator(".keys button").evaluateAll((buttons) => buttons.every((button) => button.getAttribute("tabindex") === "-1"))).toBe(true);
});

test("[reduced-motion] reduced motion removes the kiosk animations", async ({ page, booth }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installFakeSpeech(page, { scripted: false });
  await page.goto(`${booth.url}/?card=1`);
  await expect(page.locator("body")).toHaveAttribute("data-screen", "ask");
  expect(await page.locator("kbd.space").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  await page.keyboard.down("Space");
  await expect(page.locator("body")).toHaveClass(/holding/);
  expect(await page.locator(".words").evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("none");
  await page.keyboard.up("Space");
});
