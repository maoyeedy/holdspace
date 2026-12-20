# History

Why the code is the way it is. Not instructions: CLAUDE.md is.

## 2026-12-12: Google Chrome only, on-device only

Firefox support and Chrome's cloud fallback were removed to keep the stand small. Chrome's on-device recognition was clearly better than Firefox 162's by voice. The last commit with both is branch `dev/firefox`; its CLAUDE.md records every Firefox finding (warm sessions, withheld last word, stray "I", first word clipped by a session per hold).

## Chrome findings that still shape the code

- A session per hold. Chrome's on-device session hears talk before SPACE and finalizes it late, so a session kept open put that talk at the start of the answer (2026-12-12, voice and `ptt-check`).
- Release calls `stop()`; `onend` commits; ENTER awaits it (`settled()`, capped at 3 s). On-device took about 0.5 s from the last word to the final result.
- Chrome ends a session on silence by itself; `onend` restarts it while SPACE is held.
- First text appears 0.5-0.8 s after the first word: the engine's decode delay.
- `speechStartTime`/`speechEndTime` sit on `SpeechRecognitionResult`; a session started at key-down has nothing to gate with them.
- Chromium distro builds and other Chromium browsers are not supported: only Google Chrome is tested.

## Mic picker removed (2026-12-12)

The self-test once had a mic picker and level meter, added while chasing an unexplained Firefox real-mic failure. The system's sound settings already choose the input, so the stand uses Chrome's default mic.

## Kiosk without a text box (2026-12-11)

The first real demo day showed visitors reading a text box as "type here", so the stand has none. Sources: `docs/design.md`.

## Results merged into setup (2026-12-12)

The results page was a separate tab the operator had to find, reload and keep next to the editor. The setup page now shows the answers beside the cards, newest first, and polls every 5 s like the kiosk polls its config. New answers are prepended rather than the list rebuilt, so Chrome's scroll anchoring keeps the reader in place and the card editors are never touched while someone types. The empty list carries the first-run steps (write the cards, Open booth + F11, answers show up here), so there is no help text elsewhere.

## Operator wording (2026-12-12)

Sources for each point: `docs/design.md`.

- The hints field, the one whose meaning is not obvious once filled, has a visible label ("Words to listen for"); name and question keep example placeholders.
- Save status: one quiet line, "Saving..." then "Saved"; failures in red, never auto-dismissed.
- Per-card links moved from the startup output to each card ("Open alone"), where the card is.
- Startup output: the event, setup, booth, files, then one next step. `--help` prints the three ways to start. A busy port gets one line instead of a stack trace.
- Chrome is found in Program Files or the per-user LocalAppData install on Windows, through `open -a` on macOS.

## Color picker removed from setup (2026-12-12)

Each new card takes the next color of a fixed palette, which already reads well. A picker needed its own styling, presets and save rules for little gain, so the setup page has none. `color` in `booth.toml` still works for anyone who wants a specific color.

## 2026-12-20: Bun development gate

The dev scripts are strict TypeScript under `scripts/tsconfig.json`; `src` and `public` remain checked JavaScript for the published Node bin and no-build browser contract. `bun run check` (also `just check`) installs locked dev dependencies when `node_modules` is absent, then typechecks all four projects, lints with zero warnings, checks formatting and runs tests. CI runs it on every push and pull request; `.githooks` provides optional local staged and pre-push checks.

`public/tsconfig.json` keeps `strict: false` deliberately: strict browser annotation requires null-guard and API-shape decisions, not a compiler swap. Bun lint covers JavaScript and TypeScript only; other text formats get format checks. `scripts/clips.ps1` stays PowerShell for Windows SAPI. Strict checking also exposed an undefined `which` in the e2e click screenshot path; it now uses the existing `mode` value, preserving the intended `holding-click.png` name.

## 2026-12-20: Playwright browser gate

The deterministic browser modes moved from a monolithic Puppeteer script to Playwright Test, while the real-model and screenshot tools use the Playwright library through the same installed stable Chrome channel. Playwright Test supplies isolated fixtures, web-first assertions and failure traces; each spec starts a fresh temp event on a dynamic port instead of sharing fixed ports and sleeping for startup. Browser exceptions now fail the suite, and `just check` runs both the Bun unit tests and the browser specs. CI uses the GitHub runner's installed Google Chrome rather than downloading another browser.

The first self-test spec reproduced `cfg.games.flatMap` throwing before the sample and voice handlers were installed. It now reads `cfg.cards`; the real `speech-check` subsequently recognized the sample with 100% of words. This is why browser exceptions are failures rather than log lines.

The sent-screen spec caught another visible gap: SPACE started the next recognition session without calling `pressed(true)`, so the on-screen key did not show the hold until a repeat keydown. The sent-screen branch now sets the same signifier as the ordinary ask-screen branch, with the failing spec reproduced before the one-line fix.

The setup specs reproduced a data-safety bug with two identical new cards: the server assigned distinct ids, but the client matched id-less cards by name and question and gave both local editors the first id, so the next save was rejected. The client now keeps the filtered complete-card array and reads returned ids by its order, which the server preserves; the regression spec checks both editors' links and the second saved config.

## 2026-12-20: App hardening

- Rapid ENTER reproduced three permanent copies of one answer, and an idle save reproduced an uncaught rejection. Sends and idle saves now exclude one another and new input until the operation settles; a blocked SPACE needs a fresh key press. A failed save keeps the draft for explicit ENTER rather than risking a duplicate through an automatic retry.
- Setup reproduced overlapping PUTs, stale `Saved` statuses, stacked polls and answers-list rebuilds. Saves now carry the latest edit forward, stale responses only return ids to their captured cards, polls are single-flight, and answer labels update in place. Poll and save failures have separate status ownership.
- Two concurrent config PUTs reproduced duplicate new-card ids on the old server. Config mutations, answer appends and entry reads now share one queue. JSONL failures name the file and line and never skip data; only a missing file means zero answers. Posted card ids and questions stay whole, and an invalid `PORT` gets one actionable line.
- A fatal-error fake reproduced 81 recognizer starts in 300 ms on the old code. Fatal errors now commit heard words and end the session; a fresh hold is required, while silence-end replacement and the 3 s ENTER cap remain. The self-test page gained the same window-release rule and contains sample/install failures in its existing log and score.
- A failed ENTER followed by an idle minute reproduced a second POST. Failed saves now disarm idle saves until a fresh draft or explicit ENTER; a successful retry clears its old error. ESC during a pointer hold also left SPACE blocked, so pointer release now rearms the key.
- A raw-socket repro split a UTF-8 code point across request chunks and stored replacement characters. Request bodies now decode after all bytes arrive. Interior blank JSONL lines fail with their path and line instead of being skipped, and config PUTs write only the card contract fields.
- Browser fixtures now launch the published server under Node. Standalone Chrome tools use dynamic ports and readiness probes instead of fixed ports and sleeps, and uncaught page errors fail them. Every product fix above had a regression that failed on the old code first.

## 2026-12-20: Submission limits and CSV formula mitigation

- JSON mutation bodies now have a 1048576-byte limit. Declared and chunked bodies are drained with at most that many bytes retained before a 413; an early-close implementation reset the client, so the final reader does not destroy the socket. Existing JSONL history remains uncapped.
- New normalized answers over 16000 Unicode code points get a 400 and are not appended. The limit is four times the former 4000-code-unit cap and preserves the 5000-character compatibility case. Card ids, questions and stored answers are never truncated.
- CSV export prefixes formula-like cells, including leading-whitespace, control and full-width variants, with a tab inside the quotes. Raw JSONL stays unchanged. Source and limitation: https://wstg.owasp.org/latest/11-Injection/12-CSV_Injection/. Spreadsheet application behavior was not verified; tests pin the exported bytes and raw-data preservation.
