// Stays JavaScript: the published Node bin imports this file without a build step.
// @ts-check
import { parse, stringify } from "smol-toml";

/** @typedef {{ id: string, name: string, question: string, color: string, hints: string[] }} Card */
/** @typedef {{ title: string, lang: string, event?: string, cards: Card[] }} Config */
/** @typedef {{ ts: string, card: string | null, question: string, text: string, unsent?: boolean, game?: string | null }} Entry */
/** @typedef {{ config: string, dataDir: string }} BoothPaths */

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
/** One digit key per card, 4 columns by 2 rows on the kiosk and 2 by 4 on the setup page. */
export const MAX_CARDS = 8;

/** Reads booth.toml. Older files ([[game]], a top-level question, an `event` name) still read:
 *  a lone question becomes one card, and `event` keeps naming the entries file it already wrote.
 *  @param {string} source @returns {Config} */
export function parseConfig(source) {
  /** @type {Record<string, any>} */
  const raw = parse(source);
  const title = String(raw.title ?? "Feedback");
  /** @type {any[]} */
  let list = raw.card ?? raw.game ?? [];
  if (!Array.isArray(list)) throw new Error("card list must be an array");
  if (list.length === 0 && raw.question) list = [{ id: "general", name: title, question: raw.question }];
  if (list.length === 0) throw new Error("add at least one card");
  if (list.length > MAX_CARDS) throw new Error(`at most ${MAX_CARDS} cards`);
  /** @type {Card[]} */
  const cards = list.map((c, i) => {
    if (typeof c !== "object" || c === null || Array.isArray(c)) throw new Error(`card #${i + 1} must be an object`);
    if (typeof c.id !== "string" || !SLUG.test(c.id)) throw new Error(`card #${i + 1} needs a lowercase slug id`);
    if (typeof c.name !== "string" || c.name === "" || typeof c.question !== "string" || c.question === "") throw new Error(`card "${c.id}" needs a non-empty string name and question`);
    if (c.color !== undefined && typeof c.color !== "string") throw new Error(`card "${c.id}" color must be a string`);
    if (c.hints !== undefined && (!Array.isArray(c.hints) || c.hints.some((/** @type {unknown} */ h) => typeof h !== "string"))) throw new Error(`card "${c.id}" hints must be an array of strings`);
    return { id: c.id, name: c.name, question: c.question, color: c.color ?? "#2b3a2c", hints: c.hints ?? [] };
  });
  if (new Set(cards.map((c) => c.id)).size !== cards.length) throw new Error("card ids must be unique");
  /** @type {Config} */
  const cfg = { title, lang: String(raw.lang ?? "en-US"), cards };
  if (raw.event !== undefined) {
    if (!SLUG.test(String(raw.event))) throw new Error(`event must be a lowercase slug, got "${raw.event}"`);
    cfg.event = String(raw.event);
  }
  return cfg;
}

/** The entries file next to booth.toml: answers.jsonl, or <event>.jsonl for an older config.
 *  @param {Config} cfg @returns {string} */
export const entriesName = (cfg) => (cfg.event ? `${cfg.event}.jsonl` : "answers.jsonl");

/** The card an entry answered; older entries call it game. @param {Entry} e */
export const cardOf = (e) => e.card ?? e.game ?? null;

/** New answers are rejected, never truncated, above this normalized Unicode code-point count. */
const MAX_ANSWER_CODE_POINTS = 16_000;

/** Validates a posted entry against the config; returns the entry to store or an error message.
 *  @param {unknown} body @param {Config} cfg @param {Date} now @returns {Entry | string} */
export function toEntry(body, cfg, now) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return "body must be an object";
  const b = /** @type {Record<string, unknown>} */ (body);
  const text = typeof b.text === "string" ? b.text.replace(/\s+/g, " ").trim() : "";
  if (!text) return "text is empty";
  if (Array.from(text).length > MAX_ANSWER_CODE_POINTS) return `text exceeds the ${MAX_ANSWER_CODE_POINTS}-character limit`;
  if (b.card != null && typeof b.card !== "string") return "card must be a string or null";
  if (b.question !== undefined && typeof b.question !== "string") return "question must be a string";
  if (b.unsent !== undefined && typeof b.unsent !== "boolean") return "unsent must be a boolean";
  const cardId = typeof b.card === "string" ? b.card : null;
  const card = cardId === null ? null : cfg.cards.find((c) => c.id === cardId);
  // A card the config no longer has is a kiosk that loaded an older config: the visitor's words
  // are kept anyway, with the question that kiosk showed.
  const asked = typeof b.question === "string" ? b.question : "";
  /** @type {Entry} */
  const entry = { ts: now.toISOString(), card: cardId, question: card ? card.question : asked, text };
  if (b.unsent === true) entry.unsent = true;
  return entry;
}

/** Quoting alone does not stop spreadsheet formulas. A tab inside the quotes is OWASP's
 *  observed Excel-resistant mitigation; it changes only this export, never the raw JSONL. */
const FORMULA_PREFIX = /^\s*[=+\-@\t\r\n\uff0b\uff0d\uff1d\uff20]/;

/** @param {Entry[]} entries @returns {string} */
export function toCsv(entries) {
  const cell = (/** @type {unknown} */ v) => {
    const text = String(v ?? "");
    const safe = FORMULA_PREFIX.test(text) ? `\t${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const head = ["ts", "card", "question", "text", "unsent"];
  const rows = entries.map((e) => [e.ts, cardOf(e) ?? "", e.question, e.text, e.unsent ? "yes" : ""].map(cell).join(","));
  return [head.join(","), ...rows].join("\n") + "\n";
}

/** A start argument is a path (a folder or a .toml of your own) or an event name in the
 *  per-user folder. @param {string} arg @returns {boolean} */
export const isPath = (arg) => /[\\/]/.test(arg) || arg.startsWith(".") || arg.endsWith(".toml");

/** Where a booth started on a folder or a .toml file reads its config and writes entries:
 *  a folder means its booth.toml; entries go next to the config.
 *  @param {string} arg @param {boolean} isDir @returns {BoothPaths} */
export function resolveBooth(arg, isDir) {
  const join = (/** @type {string} */ d, /** @type {string} */ f) => d.replace(/[\\/]+$/, "") + "/" + f;
  const dirOf = (/** @type {string} */ p) => p.replace(/[\\/][^\\/]*$/, "") || ".";
  const config = isDir ? join(arg, "booth.toml") : arg;
  return { config, dataDir: dirOf(config) };
}

/** The per-user folder that holds every event when holdspace starts with no folder.
 *  @param {string} platform @param {Record<string, string | undefined>} env @param {string} home @returns {string} */
export function dataHome(platform, env, home) {
  if (platform === "win32") return (env.APPDATA ?? home + "/AppData/Roaming") + "/holdspace";
  if (platform === "darwin") return home + "/Library/Application Support/holdspace";
  return (env.XDG_CONFIG_HOME || home + "/.config") + "/holdspace";
}

/** A lowercase slug for ids and folder names, unique among taken; "" becomes fallback.
 *  @param {string} text @param {Iterable<string>} taken @param {string} fallback @returns {string} */
export function uniqueSlug(text, taken, fallback) {
  const base =
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || fallback;
  const used = new Set(taken);
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/** The booth.toml text for a config; parseConfig reads it back to the same config.
 *  @param {Config} cfg @returns {string} */
export function toToml(cfg) {
  const { cards, ...top } = cfg;
  return stringify({ ...top, card: cards }) + "\n";
}
