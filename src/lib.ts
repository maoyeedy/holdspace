export type Game = { id: string; name: string; question: string; color: string; hints: string[] };
export type Config = { title: string; event: string; question: string; lang: string; games: Game[] };
export type Entry = {
  ts: string;
  event: string;
  game: string | null;
  question: string;
  text: string;
  unsent?: boolean;
};

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

export function parseConfig(source: string): Config {
  const raw = Bun.TOML.parse(source) as Record<string, any>;
  const event = String(raw.event ?? "booth");
  if (!SLUG.test(event)) throw new Error(`event must be a lowercase slug, got "${event}"`);
  const games: Game[] = (raw.game ?? []).map((g: any, i: number) => {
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

/** Validates a posted entry against the config; returns the entry to store or an error message. */
export function toEntry(body: unknown, cfg: Config, now: Date): Entry | string {
  if (typeof body !== "object" || body === null) return "body must be an object";
  const b = body as Record<string, unknown>;
  const text = typeof b.text === "string" ? b.text.replace(/\s+/g, " ").trim() : "";
  if (!text) return "text is empty";
  if (text.length > 4000) return "text is too long";
  const gameId = b.game == null ? null : String(b.game);
  const game = gameId === null ? null : cfg.games.find((g) => g.id === gameId);
  if (gameId !== null && !game) return `unknown game "${gameId}"`;
  const entry: Entry = {
    ts: now.toISOString(),
    event: cfg.event,
    game: gameId,
    question: game ? game.question : cfg.question,
    text,
  };
  if (b.unsent === true) entry.unsent = true;
  return entry;
}

export function toCsv(entries: Entry[]): string {
  const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["ts", "game", "question", "text", "unsent"];
  const rows = entries.map((e) => [e.ts, e.game ?? "", e.question, e.text, e.unsent ? "yes" : ""].map(cell).join(","));
  return [head.join(","), ...rows].join("\n") + "\n";
}

export type BoothPaths = { config: string; dataDir: string; demo: boolean };

/** Where the booth reads its config and writes entries. No arg: the example, saved to a temp dir.
 *  A folder: its booth.toml. A .toml file: that file. Entries go next to the config; DATA_DIR overrides. */
export function resolveBooth(arg: string | undefined, isDir: boolean, env: { example: string; tmp: string; dataDir?: string }): BoothPaths {
  const join = (d: string, f: string) => d.replace(/[\\/]+$/, "") + "/" + f;
  const dirOf = (p: string) => p.replace(/[\\/][^\\/]*$/, "") || ".";
  const config = arg === undefined ? env.example : isDir ? join(arg, "booth.toml") : arg;
  const dataDir = env.dataDir ?? (arg === undefined ? env.tmp : dirOf(config));
  return { config, dataDir, demo: arg === undefined };
}
