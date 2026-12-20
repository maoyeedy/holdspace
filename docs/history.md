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

The dev scripts are strict TypeScript under `scripts/tsconfig.json`; `src` and `public` remain checked JavaScript for the published Node bin and no-build browser contract. `bun run check` (also `just check`) installs locked dev dependencies when `node_modules` is absent, then typechecks all three projects, lints with zero warnings, checks formatting and runs tests. CI runs it on every push and pull request; `.githooks` provides optional local staged and pre-push checks.

`public/tsconfig.json` keeps `strict: false` deliberately: strict browser annotation requires null-guard and API-shape decisions, not a compiler swap. Bun lint covers JavaScript and TypeScript only; other text formats get format checks. `scripts/clips.ps1` stays PowerShell for Windows SAPI. Strict checking also exposed an undefined `which` in the e2e click screenshot path; it now uses the existing `mode` value, preserving the intended `holding-click.png` name.

## 2026-12-20: Playwright browser gate

The deterministic browser modes moved from a monolithic Puppeteer script to Playwright Test, while the real-model and screenshot tools use the Playwright library through the same installed stable Chrome channel. Playwright Test supplies isolated fixtures, web-first assertions and failure traces; each spec starts a fresh temp event on a dynamic port instead of sharing fixed ports and sleeping for startup. Browser exceptions now fail the suite, and `just check` runs both the Bun unit tests and the browser specs. CI uses the GitHub runner's installed Google Chrome rather than downloading another browser.

The first self-test spec reproduced `cfg.games.flatMap` throwing before the sample and voice handlers were installed. It now reads `cfg.cards`; the real `speech-check` subsequently recognized the sample with 100% of words. This is why browser exceptions are failures rather than log lines.

The sent-screen spec caught another visible gap: SPACE started the next recognition session without calling `pressed(true)`, so the on-screen key did not show the hold until a repeat keydown. The sent-screen branch now sets the same signifier as the ordinary ask-screen branch, with the failing spec reproduced before the one-line fix.

The setup specs reproduced a data-safety bug with two identical new cards: the server assigned distinct ids, but the client matched id-less cards by name and question and gave both local editors the first id, so the next save was rejected. The client now keeps the filtered complete-card array and reads returned ids by its order, which the server preserves; the regression spec checks both editors' links and the second saved config.
