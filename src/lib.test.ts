import { expect, test } from "bun:test";
import { type BoothPaths, parseConfig, resolveBooth, toCsv, toEntry } from "./lib.js";

const cfg = parseConfig(await Bun.file(new URL("../booth.example.toml", import.meta.url)).text());
const now = new Date("2026-12-11T13:00:00Z");

test("an entry is stored only for a known game or none, with non-empty text", () => {
  const cases: [unknown, string | object][] = [
    [{ game: "common-seal", text: "  make it  fly " }, { game: "common-seal", text: "make it fly", question: "What did you try to make the seal do?" }],
    [{ game: null, text: "cool booth" }, { game: null, text: "cool booth", question: cfg.question }],
    [{ game: "suspense", text: "x", unsent: true }, { game: "suspense", unsent: true }],
    [{ game: "nope", text: "hi" }, 'unknown game "nope"'],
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

test("entries are saved next to the config; no argument is a demo saved to temp", () => {
  const env = { example: "/repo/booth.example.toml", tmp: "/tmp/booth-demo" };
  const cases: [string | undefined, boolean, object, BoothPaths][] = [
    [undefined, false, env, { config: "/repo/booth.example.toml", dataDir: "/tmp/booth-demo", demo: true }],
    ["/ev/demo-day", true, env, { config: "/ev/demo-day/booth.toml", dataDir: "/ev/demo-day", demo: false }],
    ["/ev/demo-day/", true, env, { config: "/ev/demo-day/booth.toml", dataDir: "/ev/demo-day", demo: false }],
    ["C:\\ev\\day.toml", false, env, { config: "C:\\ev\\day.toml", dataDir: "C:\\ev", demo: false }],
    ["/ev/day.toml", false, { ...env, dataDir: "/override" }, { config: "/ev/day.toml", dataDir: "/override", demo: false }],
  ];
  for (const [arg, isDir, e, want] of cases) expect(resolveBooth(arg, isDir, e as typeof env)).toEqual(want);
});
