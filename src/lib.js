// @ts-check
import { parse, stringify } from "smol-toml";

/** @typedef {{ id: string, name: string, question: string, color: string, hints: string[] }} Game */
/** @typedef {{ title: string, event: string, question: string, lang: string, games: Game[] }} Config */
/** @typedef {{ ts: string, event: string, game: string | null, question: string, text: string, unsent?: boolean }} Entry */
/** @typedef {{ config: string, dataDir: string }} BoothPaths */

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
  const gameId = b.game == null ? null : String(b.game).slice(0, 100);
  const game = gameId === null ? null : cfg.games.find((g) => g.id === gameId);
  // A game the config no longer has is a kiosk that loaded an older config: the visitor's words
  // are kept anyway, with the question that kiosk showed.
  const asked = typeof b.question === "string" ? b.question.slice(0, 1000) : "";
  /** @type {Entry} */
  const entry = {
    ts: now.toISOString(),
    event: cfg.event,
    game: gameId,
    question: game ? game.question : gameId === null ? cfg.question : asked,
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
  const base = text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || fallback;
  const used = new Set(taken);
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/** The booth.toml text for a config; parseConfig reads it back to the same config.
 *  @param {Config} cfg @returns {string} */
export function toToml(cfg) {
  const { games, ...top } = cfg;
  return stringify(games.length ? { ...top, game: games } : top) + "\n";
}
