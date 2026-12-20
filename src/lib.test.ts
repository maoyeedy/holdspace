import { expect, test } from "bun:test";
import { type BoothPaths, dataHome, entriesName, isPath, parseConfig, resolveBooth, toCsv, toEntry, toToml, uniqueSlug } from "./lib.js";

const cfg = parseConfig(await Bun.file(new URL("../booth.example.toml", import.meta.url)).text());
const now = new Date("2026-12-11T13:00:00Z");

test("every non-empty answer is stored, even for a card the config no longer has", () => {
  const cases: [unknown, string | object][] = [
    [
      { card: "worked", text: "  the  music " },
      { card: "worked", text: "the music", question: "What worked for you?" },
    ],
    [
      { card: "idea", text: "x", unsent: true },
      { card: "idea", unsent: true },
    ],
    [
      { card: "removed", text: "hi", question: "Old question?" },
      { card: "removed", text: "hi", question: "Old question?" },
    ],
    [{ card: "idea", text: "   " }, "text is empty"],
    [null, "body must be an object"],
  ];
  for (const [body, want] of cases) {
    const got = toEntry(body, cfg, now);
    if (typeof want === "string") expect(got).toBe(want);
    else expect(got).toMatchObject({ ts: "2026-12-11T13:00:00.000Z", ...want });
  }
});

test("toEntry keeps the full posted card id and the kiosk-shown question beyond 100 and 1000 chars", () => {
  const longId = "card-" + "x".repeat(150);
  const longQuestion = "q".repeat(1200);
  const entry = toEntry({ card: longId, text: "hi", question: longQuestion }, cfg, now);
  expect(entry).toMatchObject({ card: longId, question: longQuestion });
});

test("toEntry rejects a non-string card, a non-string question and a non-boolean unsent", () => {
  const cases: unknown[] = [
    { card: 5, text: "hi" },
    { card: true, text: "hi" },
    { card: "idea", text: "hi", question: 5 },
    { card: "idea", text: "hi", question: null },
    { card: "idea", text: "hi", unsent: "yes" },
    { card: "idea", text: "hi", unsent: null },
  ];
  for (const body of cases) expect(typeof toEntry(body, cfg, now)).toBe("string");
});

test("toEntry keeps answers beyond the former 4000-code-unit cap", () => {
  const text = "x".repeat(5000);
  expect(toEntry({ card: "idea", text }, cfg, now)).toMatchObject({ card: "idea", text });
});

test("toEntry caps new answers at 16000 Unicode code points without truncating them", () => {
  const emoji = String.fromCodePoint(0x1f600);
  const cases: [string, string | object][] = [
    ["x".repeat(16000), { card: "idea", text: "x".repeat(16000) }],
    ["x".repeat(16001), "text exceeds the 16000-character limit"],
    [emoji.repeat(16000), { card: "idea", text: emoji.repeat(16000) }],
    [emoji.repeat(16001), "text exceeds the 16000-character limit"],
  ];
  for (const [text, want] of cases) {
    const got = toEntry({ card: "idea", text }, cfg, now);
    if (typeof want === "string") expect(got).toBe(want);
    else expect(got).toMatchObject(want);
  }
});

test("a booth has one to eight cards, each with a unique slug id", () => {
  expect(() => parseConfig('title = "x"')).toThrow("at least one card");
  const many = (n: number) => Array.from({ length: n }, (_, i) => `[[card]]\nid="c${i}"\nname="n"\nquestion="q"`).join("\n");
  expect(parseConfig(many(8)).cards).toHaveLength(8);
  expect(() => parseConfig(many(9))).toThrow("at most 8 cards");
  expect(() => parseConfig('[[card]]\nid = "Bad Id"\nname = "a"\nquestion = "q"')).toThrow();
  expect(() => parseConfig('[[card]]\nid="a"\nname="a"\nquestion="q"\n[[card]]\nid="a"\nname="b"\nquestion="q"')).toThrow();
});

test("parseConfig reports a non-array card list as a validation Error, not a TypeError", () => {
  const cases = ['card = "nope"', "game = 5", 'card = { id = "a", name = "n", question = "q" }'];
  for (const source of cases) {
    let thrown: unknown;
    try {
      parseConfig(source);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(thrown).not.toBeInstanceOf(TypeError);
  }
});

test("parseConfig rejects non-string card fields instead of accepting them", () => {
  const cases = [
    '[[card]]\nid = 5\nname = "n"\nquestion = "q"',
    '[[card]]\nid = "a"\nname = 5\nquestion = "q"',
    '[[card]]\nid = "a"\nname = "n"\nquestion = 5',
    '[[card]]\nid = "a"\nname = "n"\nquestion = "q"\ncolor = 5',
    '[[card]]\nid = "a"\nname = "n"\nquestion = "q"\nhints = "x"',
    '[[card]]\nid = "a"\nname = "n"\nquestion = "q"\nhints = ["x", 5]',
    "question = 5",
  ];
  for (const source of cases) expect(() => parseConfig(source)).toThrow();
});

test("older configs still read, and keep writing to the entries file they started", () => {
  const old = parseConfig('title = "Day"\nevent = "demo-day"\nquestion = "Anything?"');
  expect(old.cards).toEqual([{ id: "general", name: "Day", question: "Anything?", color: "#2b3a2c", hints: [] }]);
  expect(entriesName(old)).toBe("demo-day.jsonl");
  expect(parseConfig('[[game]]\nid="seal"\nname="Seal"\nquestion="q"').cards[0].id).toBe("seal");
  expect(entriesName(cfg)).toBe("answers.jsonl");
});

test("CSV quotes every cell so commas, quotes and newlines survive", () => {
  const csv = toCsv([
    { ts: "t", card: "c", question: "q", text: 'say "hi", ok' },
    { ts: "t", card: null, game: "g", question: "q", text: "old" },
  ]);
  expect(csv).toBe('ts,card,question,text,unsent\n"t","c","q","say ""hi"", ok",""\n"t","g","q","old",""\n');
});

test("CSV prefixes formula-like cells with a tab inside the quotes", () => {
  const cases: [string, string][] = [
    ["=1+1", '"\t=1+1"'],
    ["+1+1", '"\t+1+1"'],
    ["-1+1", '"\t-1+1"'],
    ["@SUM(1,1)", '"\t@SUM(1,1)"'],
    ["\t=1+1", '"\t\t=1+1"'],
    ["\r=1+1", '"\t\r=1+1"'],
    ["\n=1+1", '"\t\n=1+1"'],
    ["  =1+1", '"\t  =1+1"'],
    ["\uFF1D1+1", '"\t\uFF1D1+1"'],
    ["\uFF0B1+1", '"\t\uFF0B1+1"'],
    ["\uFF0D1+1", '"\t\uFF0D1+1"'],
    ["\uFF201+1", '"\t\uFF201+1"'],
    ["safe =1+1", '"safe =1+1"'],
    ["1+1", '"1+1"'],
    ["", '""'],
  ];
  for (const [text, cell] of cases) {
    const csv = toCsv([{ ts: "t", card: null, question: "q", text }]);
    expect(csv, JSON.stringify(text)).toBe(`ts,card,question,text,unsent\n"t","","q",${cell},""\n`);
  }
});

test("a start argument with a slash, a leading dot or .toml is a path; anything else an event name", () => {
  const cases: [string, boolean][] = [
    ["Spring Jam", false],
    ["demo-day", false],
    ["./ev", true],
    ["ev/", true],
    ["C:\\ev", true],
    ["day.toml", true],
  ];
  for (const [arg, want] of cases) expect(isPath(arg)).toBe(want);
});

test("entries are saved next to the config", () => {
  const cases: [string, boolean, BoothPaths][] = [
    ["/ev/demo-day", true, { config: "/ev/demo-day/booth.toml", dataDir: "/ev/demo-day" }],
    ["/ev/demo-day/", true, { config: "/ev/demo-day/booth.toml", dataDir: "/ev/demo-day" }],
    ["C:\\ev\\day.toml", false, { config: "C:\\ev\\day.toml", dataDir: "C:\\ev" }],
  ];
  for (const [arg, isDir, want] of cases) expect(resolveBooth(arg, isDir)).toEqual(want);
});

test("events live in the per-user config folder of each OS", () => {
  const cases: [string, Record<string, string>, string][] = [
    ["win32", { APPDATA: "C:/Users/a/AppData/Roaming" }, "C:/Users/a/AppData/Roaming/holdspace"],
    ["darwin", {}, "/Users/a/Library/Application Support/holdspace"],
    ["linux", {}, "/home/a/.config/holdspace"],
    ["linux", { XDG_CONFIG_HOME: "/xdg" }, "/xdg/holdspace"],
  ];
  for (const [platform, env, want] of cases) expect(dataHome(platform, env, platform === "darwin" ? "/Users/a" : "/home/a")).toBe(want);
});

test("names become unique lowercase slugs", () => {
  const cases: [string, string[], string][] = [
    ["Spring Jam!", [], "spring-jam"],
    ["Music", ["music", "music-2"], "music-3"],
    ["???", [], "card"],
    ["Caf\u00e9 Demo", [], "cafe-demo"],
  ];
  for (const [text, taken, want] of cases) expect(uniqueSlug(text, taken, "card")).toBe(want);
});

test("a config saved by the setup page reads back unchanged", () => {
  for (const c of [cfg, { ...cfg, event: "demo-day" }, { ...cfg, title: 'say "hi"\nnow' }]) expect(parseConfig(toToml(c))).toEqual(c);
});
