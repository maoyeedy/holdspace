# CLAUDE.md -- holdspace

Walk-up feedback stand for demo days and playtests: pick a game, hold SPACE and talk, ENTER sends. README.md is the operator's guide; this file is for development.

## Product

- Small and polished. One browser (Google Chrome 142+ with its on-device speech model), one flow, one server. No cloud fallback, no other browsers.
- A computer that misses the requirement gets one sentence on the setup screen; the fix is to update Chrome, not to support it.
- Before adding a mode, flag, fallback, retry or option, ask whether the stand is worse without it. Default: leave it out. Removing beats configuring.
- Don't test or maintain for every OS, device or Chrome version; the README states the requirement.
- Kiosk: no text box, no instructions, no explanatory copy. The on-screen keys are the instruction; fix a signifier, don't add a sentence.
- `lang` is `en-US`: Chrome's desktop on-device model is English only (`docs/versions.md`).
- Test only on the installed stable Chrome; don't pin or matrix-test older versions. `MIN_CHROME` plus the runtime `available()` check is the contract.
- The stand uses Chrome's default microphone; choosing a mic is the system's job, not the stand's.
- Font is Onest (`public/fonts/`, self-hosted) on every page.

## Layout

- `src/lib.js` -- config parsing (`smol-toml`), entry validation, CSV; tested in `src/lib.test.ts`.
- `src/server.js` -- Node server (`node:http`, no framework) on `localhost` (a secure context, needed for speech) and the package `bin`. Appends entries to `<event>.jsonl` next to the event's `booth.toml`; never in the repo. No argument: events are folders in the per-user config folder (`dataHome`; `HOLDSPACE_HOME` overrides), `state.json` names the one on the booth, and the setup page opens only when stdout is a terminal (so test runs open nothing). A folder argument: that one event. Plain JavaScript with JSDoc (`checkJs`): Node does not strip types inside `node_modules`, so the published `bin` cannot be `.ts`. Bun is for dev only (tests, scripts).
- `public/` -- plain JavaScript, no build; served fresh from disk, so a reload picks up edits. Page logic lives in `.js` files, never inline `<script>`.
- `public/speech.js` -- all Web Speech handling; `MIN_CHROME` is the version check. `app.js` the kiosk, `results.js` the reader, `setup.js` + `setup.css` the operator's editor (`/setup`; writes `booth.toml` through `PUT /api/config`, so hand-written comments are lost).
- `public/selftest.html` -- dev and troubleshooting page (browser check, model status, sample recognition, voice test with event log). Not linked from the kiosk or the startup output.
- `scripts/` -- e2e, speech-check, ptt-check, all in the installed Google Chrome via puppeteer-core (`browsers.ts`). `clips.ps1` makes `scripts/clips/*.wav`.
- `docs/history.md` -- why things are as they are; `docs/references.md` -- engine and spec links; `docs/firefox.md` -- the removed Firefox and cloud paths, pros and cons; `docs/versions.md` -- why 142, platform and privacy findings, open questions.

## Commands

- `just check` (type-check src and public), `just test`, `just e2e`, `just speech-check`, `just ptt-check`; `just --list` for the rest.
- Change `speech.js` -> `just e2e` and `just ptt-check`, then a voice test on the kiosk: clips through a track do not reproduce every voice bug.
- `scripts/e2e.ts` reads `2026-12-11-demo-day.jsonl`: update the name if `event` in `booth.example.toml` changes.

## Data safety rules (feedback is the product; keep)

- Entries are only appended (`<event>.jsonl`); nothing rewrites or deletes them.
- A non-empty answer is never rejected for a stale config: the kiosk posts its `event` and `question`, the server appends to that event's file, and a removed game keeps its id and the question shown.
- A kiosk reloads to a changed config only when nobody is mid-answer (no words, key not held).
- Config writes go through `booth.toml.tmp` + rename; the first edit of a run copies the old file to `booth.toml.bak`. Example copies and new events never overwrite (`COPYFILE_EXCL`, `wx`).
- A new game or event never reuses an id or folder name already used, including game ids found only in the entries.

## Push-to-talk rules (each fixed a real failure; keep)

- One recognition session per hold: an open session hears talk before SPACE and puts it in the answer.
- Release calls `stop()`; `onend` commits the last words; ENTER awaits that (`settled()`).
- Only words said while SPACE is down are recorded. Releasing without ENTER keeps the draft; ENTER with nothing said sends nothing.
- Test switches set before the page loads: `window.__debug` (recognizer event log) and `window.__micTrack` (fake mic for `ptt-check`). Nothing else uses them.
- A lost window (`blur`, hidden page) counts as a key release.
- `phrases` (game hints) are set on every session; they work on-device only, which is all the stand uses.
- A new speech bug gets an e2e fake that reproduces it, failing on the old code first.
