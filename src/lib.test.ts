import { expect, test } from "bun:test";
import { parseConfig, toCsv, toEntry } from "./lib";

const cfg = parseConfig(await Bun.file(new URL("../booth.toml", import.meta.url)).text());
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
