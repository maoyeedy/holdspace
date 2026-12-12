# History

Why the code is the way it is. Not instructions: CLAUDE.md is.

## 2026-12-12: Google Chrome only, on-device only

Firefox support and Chrome's cloud fallback were removed to keep the stand small. Chrome's on-device recognition was clearly better than Firefox 162's by voice. The last commit with both is tag `firefox-cloud-2026-12-12`; its CLAUDE.md records every Firefox finding (warm sessions, withheld last word, stray "I", first word clipped by a session per hold).

## Chrome findings that still shape the code

- A session per hold. Chrome's on-device session hears talk before SPACE and finalizes it late, so a session kept open put that talk at the start of the answer (2026-12-12, voice and `ptt-check`).
- Release calls `stop()`; `onend` commits; ENTER awaits it (`settled()`, capped at 3 s). On-device took about 0.5 s from the last word to the final result.
- Chrome ends a session on silence by itself; `onend` restarts it while SPACE is held.
- First text appears 0.5-0.8 s after the first word: the engine's decode delay.
- `speechStartTime`/`speechEndTime` sit on `SpeechRecognitionResult`; a session started at key-down has nothing to gate with them.
- Chromium distro builds and other Chromium browsers are not supported: only Google Chrome is tested.

## Mic picker removed (2026-12-12)

The self-test once had a mic picker and level meter, added while chasing an unexplained Firefox real-mic failure. The system's sound settings already choose the input, so the stand uses Chrome's default mic.

## Kiosk UX sources (checked 2026-12-12)

- Hold-to-talk with release as commit: https://interfacelineage.com/voice-messages
- Held quasimode, draw the key: https://interfacelineage.com/quasimodes-hold-themselves
- Walk-up voice booths: https://aaslh.org/the-new-york-historical-societys-talk-to-us-phone-booth/ -- https://www.supermassive.uk/projects/interactive-feedback-booth -- https://www.hoxton.ai/sayso
- Live transcript anatomy: https://ai-patterns.app/patterns/voice/live-transcript
- Mic signifier: https://blog.google/innovation-and-ai/technology/next-billion-users/voice-users-playbook/

The first real demo day (2026-12-11) showed visitors reading a text box as "type here", so the stand has none.

## Results merged into setup (2026-12-12)

The results page was a separate tab the operator had to find, reload and keep next to the editor. The setup page now shows the answers beside the cards, newest first, and polls every 5 s like the kiosk polls its config. New answers are prepended rather than the list rebuilt, so Chrome's scroll anchoring keeps the reader in place and the card editors are never touched while someone types. The empty list carries the first-run steps (write the cards, Open booth + F11, answers show up here): an empty state is where a new operator looks for what to do (https://www.nngroup.com/articles/empty-state-interface-design/), so no help text elsewhere.

## Operator wording (2026-12-12)

- Card fields: a placeholder disappears once typed into (https://www.nngroup.com/articles/form-design-placeholders/), so the hints field, the one whose meaning is not obvious when filled, has a visible label ("Words to listen for"); name and question keep example placeholders.
- Save status: one quiet line in a fixed place, "Saving..." then "Saved", failures in red and never auto-dismissed (https://design.gitlab.com/patterns/saving-and-feedback/).
- Per-card links moved from the startup output to each card ("Open alone"), where the card is.
- Startup output: the event, setup, booth, files, then one next step (https://clig.dev/ "suggest commands", https://vercel.com/design/cli "What next?"). `--help` prints the three ways to start. A busy port gets one line instead of a stack trace.
- Chrome is found in Program Files or the per-user LocalAppData install on Windows, through `open -a` on macOS.

## Color picker removed from setup (2026-12-12)

Each new card takes the next color of a fixed palette, which already reads well. A picker needed its own styling, presets and save rules for little gain, so the setup page has none. `color` in `booth.toml` still works for anyone who wants a specific color.
