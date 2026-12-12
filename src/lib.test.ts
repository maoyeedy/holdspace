import { expect, test } from "bun:test";
import { type BoothPaths, dataHome, parseConfig, resolveBooth, toCsv, toEntry, toToml, uniqueSlug } from "./lib.js";

const cfg = parseConfig(await Bun.file(new URL("../booth.example.toml", import.meta.url)).text());
const now = new Date("2026-12-11T13:00:00Z");

test("every non-empty answer is stored, even for a game the config no longer has", () => {
  const cases: [unknown, string | object][] = [
    [{ game: "common-seal", text: "  make it  fly " }, { game: "common-seal", text: "make it fly", question: "What did you try to make the seal do?" }],
    [{ game: null, text: "cool booth" }, { game: null, text: "cool booth", question: cfg.question }],
    [{ game: "suspense", text: "x", unsent: true }, { game: "suspense", unsent: true }],
    [{ game: "removed", text: "hi", question: "Old question?" }, { game: "removed", text: "hi", question: "Old question?" }],
    [{ game: "suspense", text: "   " }, "text is empty"],
    [null, "body must be an object"],
  ];
  for (const [body, want] of cases) {
    const got = toEntry(body, cfg, now);
    if (typeof want === "string") expect(got).toBe(want);
    else expect(got).toMatchObject({ ts: "2026-12-11T13:00:00.000Z", event: cfg.event, ...want });
  }
});

test("config with no games is a single-question booth; bad ids are rejected", () => {
  expect(parseConfig('event = "x"').games).toEqual([]);
  expect(() => parseConfig('[[game]]\nid = "Bad Id"\nname = "a"\nquestion = "q"')).toThrow();
  expect(() => parseConfig('[[game]]\nid="a"\nname="a"\nquestion="q"\n[[game]]\nid="a"\nname="b"\nquestion="q"')).toThrow();
});

test("CSV quotes every cell so commas, quotes and newlines survive", () => {
  const csv = toCsv([{ ts: "t", event: "e", game: "g", question: "q", text: 'say "hi", ok' }]);
  expect(csv).toBe('ts,game,question,text,unsent\n"t","g","q","say ""hi"", ok",""\n');
});

test("entries are saved next to the config", () => {
  const cases: [string, boolean, BoothPaths][] = [
    ["/ev/demo-day", true, { config: "/ev/demo-day/booth.toml", dataDir: "/ev/demo-day" }],
    ["/ev/demo-day/", true, { config: "/ev/demo-day/booth.toml", dataDir: "/ev/demo-day" }],
    ["C:\\ev\\day.toml", false, { config: "C:\\ev\\day.toml", dataDir: "C:\\ev" }],
  ];
  for (const [arg, isDir, want] of cases) expect(resolveBooth(arg, isDir)).toEqual(want);
});

test("with no folder, events live in the per-user config folder of each OS", () => {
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
    ["A Common Seal!", [], "a-common-seal"],
    ["Seal", ["seal", "seal-2"], "seal-3"],
    ["???", [], "game"],
    ["Caf\u00e9 Demo", [], "cafe-demo"],
  ];
  for (const [text, taken, want] of cases) expect(uniqueSlug(text, taken, "game")).toBe(want);
});

test("a config saved by the setup page reads back unchanged", () => {
  for (const c of [cfg, { ...cfg, games: [] }, { ...cfg, title: 'say "hi"\nnow' }]) expect(parseConfig(toToml(c))).toEqual(c);
});
