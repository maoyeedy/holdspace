# CLAUDE.md -- holdspace

Walk-up feedback stand for demo days, playtests, screenings and shows: pick a card (a game, a perspective like Music, or a prompt), hold SPACE and talk, ENTER sends. README.md is the operator's quick start; this file is for development.

## Product

- Small and polished. One browser (Google Chrome 142+ with its on-device speech model), one flow, one server. No cloud fallback, no other browsers.
- A computer that misses the requirement gets one sentence on the setup screen; the fix is to update Chrome, not to support it.
- Before adding a mode, flag, fallback, retry or option, ask whether the stand is worse without it. Default: leave it out. Removing beats configuring.
- Don't test or maintain for every OS, device or Chrome version; the README states the requirement.
- Kiosk: no text box, no instructions, no explanatory copy. The on-screen keys are the instruction; fix a signifier, don't add a sentence.
- `lang` is `en-US`: Chrome's desktop on-device model is English only (`docs/chrome.md`).
- Test only on the installed stable Chrome; don't pin or matrix-test older versions. `MIN_CHROME` plus the runtime `available()` check is the contract.
- The stand uses Chrome's default microphone; choosing a mic is the system's job, not the stand's.
- Font is Onest (`public/fonts/`, self-hosted) on every page.

## Layout

- `src/lib.js` -- config parsing (`smol-toml`), entry validation, CSV; tested in `src/lib.test.ts`.
- `src/server.js` -- Node server (`node:http`, no framework) on `localhost` (a secure context, needed for speech) and the package `bin`. One run serves one event: an event name is a folder in the per-user config folder (`dataHome`; `HOLDSPACE_HOME` overrides), a path (`/` or leading `.`) is a folder of your own, no argument asks at the terminal; a typed name that matches none of the existing events asks before creating it (a first run does not ask). A busy port stops the start with one line. A broken `booth.toml` stops the start with its path and error (and points at `booth.toml.bak`); it is never replaced. Appends answers to `answers.jsonl` next to the event's `booth.toml` (an older config with `event` keeps `<event>.jsonl`); never in the repo. The setup page opens in Google Chrome only when stdout is a terminal (so test runs open nothing; `CHROME=` overrides the path); the startup output ends with the one next step. Plain JavaScript with JSDoc (`checkJs`): Node does not strip types inside `node_modules`, so the published `bin` cannot be `.ts`. Bun is for dev only (tests, scripts).
- `public/` -- plain JavaScript, no build; served fresh from disk, so a reload picks up edits. Page logic lives in `.js` files, never inline `<script>`. Keep `public/tsconfig.json` at checkJs with `strict: false` deliberately; browser annotation and null-guard changes are separate behavior work.
- `public/speech.js` -- all Web Speech handling; `MIN_CHROME` is the version check. `app.js` the kiosk; `setup.js` + `setup.css` the operator's page (`/setup`): cards on the left, answers on the right (polls `/api/entries` every 5 s, prepends new ones, never touches the card editors). It writes `booth.toml` through `PUT /api/config`, so hand-written comments are lost. `/api/entries` and `/api/export.csv` are a data contract.
- `public/selftest.html` -- dev and troubleshooting page (browser check, model status, sample recognition, voice test with event log). Not linked from the kiosk or the startup output.
- `scripts/` -- e2e wrapper, speech-check, ptt-check, shots (README screenshots from fixed lorem into `shots/`), all in the installed Google Chrome via Playwright (`browsers.ts`). `booth.ts` starts their Node server on a dynamic port and waits for readiness; browser exceptions fail these checks. `clips.ps1` stays Windows SAPI PowerShell and makes `scripts/clips/*.wav`.
- `tests/` -- deterministic Playwright Test specs for the kiosk, setup page, data safety and speech contracts. `tests/fixtures.ts` starts an isolated temp event on a dynamic port per test under Node, the published runtime; `tests/fake-speech.ts` installs recognizer fakes before page scripts. `playwright.config.ts` selects the installed stable Chrome channel and keeps failure traces and screenshots in `test-results/`. Uncaught browser exceptions fail the suite.
- `docs/design.md` -- vision, scope and UX rules with their sources and inspirations; read it before changing copy or flow, and add a source there when a decision rests on one. `docs/history.md` -- why things are as they are; `docs/references.md` -- engine and spec links; `docs/chrome.md` -- why Chrome 142, platform and privacy findings, open questions; `docs/firefox.md` -- why not Firefox yet, its versions, engine, bugs and 40 languages, and how to bring it back. `README.md` is the quick start for operators; `docs/troubleshooting.md` and `docs/development.md` hold the rest. `docs/images/` holds the README images, copied from `just shots`.

## Commands

- `just check` (type-check src, public, scripts and tests, then lint, format-check, unit tests and browser specs), `just test` (Bun unit tests in `src` and `scripts`), `just e2e` (Playwright browser specs), `just speech-check`, `just ptt-check`; `just --list` for the rest. `bun run check` runs the same gate.
- Release: raise `version` in `package.json`, merge, then `just release` (pushes main, creates the GitHub release `v<version>`; `.github/workflows/npm-publish.yml` publishes through npm trusted publishing, so no token exists). 0.1.1 is taken on npm: the next release after 0.1.0 is 0.2.0. Naming, publishing and releasing npm packages: `~/.claude/skills/repo-kit/references/npm.md`.
- CI and `.githooks/pre-push` run the full gate; both local hooks fail open only when Bun is unavailable.
- Change `speech.js` -> `just e2e` and `just ptt-check`, then a voice test on the kiosk: clips through a track do not reproduce every voice bug.
- Words: an event has cards; a card has a name (a game, a perspective like Music, or a prompt) and one question. Not "game". To ask two things, use two cards; a card holds one question.
- One to 8 cards (`MAX_CARDS`: digit keys, 4x2 on the kiosk, 2x4 on the setup page); one card skips the picker. Names are never cut short: the kiosk shrinks them until the longest fits (`fitCards`), and `just e2e` checks 8 long names on common screen sizes.

## Data safety rules (feedback is the product; keep)

- Entries are only appended (`answers.jsonl`); nothing rewrites or deletes them. Older configs and entries (`[[game]]`, `question`, `event`, an entry's `game`) still read.
- A non-empty answer is never rejected for a stale config: the kiosk posts its full `card` and `question`, and a removed card keeps its id and the question shown without truncation.
- JSON mutation bodies over 1048576 bytes get 413; the reader drains the excess and retains at most the limit. Normalized new answers over 16000 Unicode code points get 400. Nothing is truncated, and existing JSONL history has no size cap.
- CSV export prefixes formula-like cells with a tab inside the quotes to reduce spreadsheet formula execution; raw JSONL answers never change. This is not a universal spreadsheet sanitizer.
- Answer appends, config mutations and entry reads are serialized. A missing entries file means zero answers; any other read error or malformed/non-object JSONL line fails with its path and line number, never silently skipped or treated as empty.
- Config writes go through `booth.toml.tmp` + rename; the first edit of a run copies the old file to `booth.toml.bak`. Example copies and new events never overwrite (`COPYFILE_EXCL`, `wx`).
- A new card never reuses an id already used, including ids found only in the entries; identical new cards keep distinct ids through setup save responses.
- Kiosk send/idle saves and setup autosaves are serialized. Stale setup responses cannot overwrite newer edits or claim `Saved`; answer polls cannot stack or replace the last good list with an error body.
- A failed kiosk save keeps the draft for an explicit ENTER, with no automatic retry because the server may already have appended it. New holds and navigation wait for the in-flight save; a blocked SPACE needs a fresh key press.
- A kiosk reloads to a changed config only when nobody is mid-answer (no words, key not held).

## Push-to-talk rules (each fixed a real failure; keep)

- One recognition session per hold: an open session hears talk before SPACE and puts it in the answer.
- Release calls `stop()`; `onend` commits the last words; ENTER awaits that (`settled()`).
- A fatal recognition error commits the words already heard and ends the session instead of restarting in an error loop; release and make a fresh hold to try again.
- Only words said while SPACE is down are recorded. Releasing without ENTER keeps the draft; ENTER with nothing said sends nothing.
- Test switches set before the page loads: `window.__debug` (recognizer event log) and `window.__micTrack` (fake mic for `ptt-check`). Nothing else uses them.
- A lost window (`blur`, hidden page) counts as a key release.
- `phrases` (card hints) are set on every session; they work on-device only, which is all the stand uses.
- A new speech or hold-signifier bug gets a browser fake that reproduces it, failing on the old code first.
