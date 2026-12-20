# Design

The vision, the scope and the UX rules behind them, each with its source. CLAUDE.md holds the short rules; this file is where they come from. Add a source here when a decision rests on one; record the decision itself in `docs/history.md`.

## Vision

A stand anyone can walk up to and talk at, and an operator can set up in a minute with `npx holdspace "<event>"`. Small and polished: one browser (Google Chrome, on-device speech), one flow, one server, no account, no cloud. Feedback is the product, so no answer is ever lost.

## Scope

In: cards (a name and one question), hold SPACE to talk, ENTER to send, answers appended to a file, one setup page for the operator, a CSV download.

Out, on purpose: other browsers and the cloud recogniser (`docs/firefox.md`), other languages than en-US (`docs/chrome.md`), a microphone picker, a color picker, accounts, a text box on the kiosk, several questions per card, analytics, editing or deleting answers.

Test before adding anything: is the stand worse without it? Removing beats configuring; one short line beats a paragraph; fix a signifier before adding a sentence.

## Kiosk (visitor)

- Hold to talk, release as the end of a turn: https://interfacelineage.com/voice-messages
- A held key is a quasimode; draw the key itself as the instruction: https://interfacelineage.com/quasimodes-hold-themselves
- Live transcript under the question, newest words in view: https://ai-patterns.app/patterns/voice/live-transcript
- A visible mic signifier while listening: https://blog.google/innovation-and-ai/technology/next-billion-users/voice-users-playbook/
- No text box: visitors at the first demo day (2026-12-11) read one as "type here".

Inspirations, walk-up voice booths:

- https://aaslh.org/the-new-york-historical-societys-talk-to-us-phone-booth/
- https://www.supermassive.uk/projects/interactive-feedback-booth
- https://www.hoxton.ai/sayso

## Setup page (operator)

- Cards left, answers right; a narrow window stacks the answers under the cards.
- The empty answers list is the first-run guide (the steps, with a direct link to the next action), not help text elsewhere: https://www.nngroup.com/articles/empty-state-interface-design/
- A placeholder vanishes once typed into, so a field whose meaning is not obvious when filled gets a visible label; placeholders only give examples: https://www.nngroup.com/articles/form-design-placeholders/
- Autosave: one quiet status line in a fixed place ("Saving...", "Saved"); a failure is red and stays until fixed: https://design.gitlab.com/patterns/saving-and-feedback/ -- https://statecraftux.com/patterns/autosave
- Live answers: new ones are prepended, never a rebuilt list, so the reader's place and the editors stay put; polling skips a hidden tab: https://shibro.dev/shibroui/demos/live-orders/
- Buttons start with a verb and name the thing ("Add card", "Download CSV"); "Open all" opens the booth with every card and pairs with each card's "Open": https://www.nngroup.com/articles/ui-copy/
- CSV export keeps raw JSONL unchanged and puts a tab inside quoted formula-like cells for spreadsheet viewing. OWASP documents this as observed Excel-resistant behavior, not a universal guarantee across programs or save/re-open workflows: https://wstg.owasp.org/latest/11-Injection/12-CSV_Injection/

## Command line (operator)

- Human-first output; suggest the next step: https://clig.dev/
- Every run answers what it acted on, what happened and what next, in one compact block: https://vercel.com/design/cli
- Startup lines in the Vite style: label, URL, nothing else; then the one next step and how to stop.
- `--help` shows examples first. Ask only when a person is at the terminal; a test run (no TTY) never prompts or opens a browser. Ctrl+C at a prompt quits.
- An error says what to do ("Port 8787 is in use: is holdspace already running?"), not a stack trace.

## Words

- An event has cards; a card has a name and one question. Not "game". "Answers", not "results" or "entries", on every operator surface.
- Sentence case; ASCII only (`--`, `...`).
