// @ts-check
import { parse } from "smol-toml";

/** @typedef {{ id: string, name: string, question: string, color: string, hints: string[] }} Game */
/** @typedef {{ title: string, event: string, question: string, lang: string, games: Game[] }} Config */
/** @typedef {{ ts: string, event: string, game: string | null, question: string, text: string, unsent?: boolean }} Entry */
/** @typedef {{ config: string, dataDir: string, demo: boolean }} BoothPaths */

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** @param {string} source @returns {Config} */
export function parseConfig(source) {
  /** @type {Record<string, any>} */
  const raw = parse(source);
  const event = String(raw.event ?? "booth");
  if (!SLUG.test(event)) throw new Error(`event must be a lowercase slug, got "${event}"`);
  /** @type {Game[]} */
  const games = (raw.game ?? []).map((/** @type {any} */ g, /** @type {number} */ i) => {
    if (!g.id || !SLUG.test(g.id)) throw new Error(`game #${i + 1} needs a lowercase slug id`);
    if (!g.name || !g.question) throw new Error(`game "${g.id}" needs name and question`);
    return { id: g.id, name: g.name, question: g.question, color: g.color ?? "#2b3a2c", hints: g.hints ?? [] };
  });
  const ids = new Set(games.map((g) => g.id));
  if (ids.size !== games.length) throw new Error("game ids must be unique");
  return {
    title: String(raw.title ?? "Feedback"),
    event,
    question: String(raw.question ?? "Anything on your mind? Say it."),
    lang: String(raw.lang ?? "en-US"),
    games,
  };
}

/** Validates a posted entry against the config; returns the entry to store or an error message.
 *  @param {unknown} body @param {Config} cfg @param {Date} now @returns {Entry | string} */
export function toEntry(body, cfg, now) {
  if (typeof body !== "object" || body === null) return "body must be an object";
  const b = /** @type {Record<string, unknown>} */ (body);
  const text = typeof b.text === "string" ? b.text.replace(/\s+/g, " ").trim() : "";
  if (!text) return "text is empty";
  if (text.length > 4000) return "text is too long";
  const gameId = b.game == null ? null : String(b.game);
  const game = gameId === null ? null : cfg.games.find((g) => g.id === gameId);
  if (gameId !== null && !game) return `unknown game "${gameId}"`;
  /** @type {Entry} */
  const entry = {
    ts: now.toISOString(),
    event: cfg.event,
    game: gameId,
    question: game ? game.question : cfg.question,
    text,
  };
  if (b.unsent === true) entry.unsent = true;
  return entry;
}

/** @param {Entry[]} entries @returns {string} */
export function toCsv(entries) {
  const cell = (/** @type {unknown} */ v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["ts", "game", "question", "text", "unsent"];
  const rows = entries.map((e) => [e.ts, e.game ?? "", e.question, e.text, e.unsent ? "yes" : ""].map(cell).join(","));
  return [head.join(","), ...rows].join("\n") + "\n";
}

/** Where the booth reads its config and writes entries. No arg: the example, saved to a temp dir.
 *  A folder: its booth.toml. A .toml file: that file. Entries go next to the config; DATA_DIR overrides.
 *  @param {string | undefined} arg @param {boolean} isDir
 *  @param {{ example: string, tmp: string, dataDir?: string }} env @returns {BoothPaths} */
export function resolveBooth(arg, isDir, env) {
  const join = (/** @type {string} */ d, /** @type {string} */ f) => d.replace(/[\\/]+$/, "") + "/" + f;
  const dirOf = (/** @type {string} */ p) => p.replace(/[\\/][^\\/]*$/, "") || ".";
  const config = arg === undefined ? env.example : isDir ? join(arg, "booth.toml") : arg;
  const dataDir = env.dataDir ?? (arg === undefined ? env.tmp : dirOf(config));
  return { config, dataDir, demo: arg === undefined };
}
