# booth-feedback

A walk-up feedback stand for playtests and demo days. A visitor picks the game they played, holds SPACE and talks, sees their words live, and presses ENTER. Each entry is one line in `<event>.jsonl`, saved next to the booth's config, with a timestamp.

Voice becomes text in the browser (Web Speech API). In Firefox 160+, and in Google Chrome once its speech model is downloaded, that runs on the laptop; no audio is stored anywhere. If Chrome cannot use or download its model, it falls back to its maker's cloud service, and the stand then shows CLOUD instead of LOCAL under the question.

## Configure

One folder per event holds its `booth.toml` and the feedback collected there; nothing is saved inside this repo, so cleaning or re-cloning it loses nothing.

```sh
bun start ~/booths/demo-day     # runs the booth; a new folder first gets booth.toml from booth.example.toml
```

To change games, edit `~/booths/demo-day/booth.toml` and restart: one `[[game]]` per game; no games -> one general question; one game -> no picker. Entries go to `~/booths/demo-day/<event>.jsonl`; the startup lines say where.

A path to a `.toml` file works too (entries go next to it). With no argument, `bun start` runs `booth.example.toml` as a demo and saves to a temp folder. `DATA_DIR=...` overrides where entries go.

Without cloning: `bunx booth-feedback <folder>` (needs Bun; not published to npm yet).

## Run (Arch Linux)

```sh
bun install
bun start <event-folder>  # http://localhost:8787 ; PORT=... to change
```

Before the event, in a normal Firefox window:

1. Open http://localhost:8787/selftest.html.
2. Click "Download the speech model" if shown; allow the microphone and tick "Remember".
3. Step 1: pick the microphone and watch the level bar jump when you talk. Step 2: "Recognise the sample" should score 70% or more (this checks the speech model without a mic).
4. Step 3: hold SPACE, talk, pause, keep talking. Check the live text and the "release -> text final" time.
5. If Firefox struggles, repeat in Google Chrome (not Chromium: no speech keys). Chrome downloads its own model from the same button and also says LOCAL once it has it.

At the booth: `firefox --kiosk http://localhost:8787` (Alt+F4 exits).

The startup lines also print commands that open the booth in a Chrome incognito or Firefox private window; `bun start <folder> --open` runs the Chrome one. A private window forgets the mic permission and the picked mic, so allow the mic (and re-pick it in the self-test) after each launch.

Two modes, same server:

- `http://localhost:8787` -- picker: choose the game, talk, a thank-you screen, back to the picker (SPACE on the thank-you screen goes back to the same question).
- `http://localhost:8787/?game=common-seal` (or `?game=1`, the 1-based position in the config) -- pinned to one game: no picker, no thank-you screen; after ENTER it stays on the question so the visitor can keep talking.

Two pinned windows side by side work: a window gives up the microphone when it loses focus, so click the one you want to talk to. An id survives reordering the games; an index does not.

## Keys

The keyboard is the main way in; every key on screen can also be clicked (hold the SPACE key with the mouse or touchpad).

| screen | key | does |
|---|---|---|
| pick | 1, 2, ... or tap | choose a game |
| ask | hold SPACE | talk; holding again adds more |
| ask | ENTER | send |
| ask | ESC | clear; again: back to the picker |

A draft left for 60 s is saved with `unsent: true` and the stand resets.

## Results

http://localhost:8787/results.html lists entries; `/api/export.csv` downloads them. The word at the top, LOCAL or CLOUD, is where the stand recognised speech in this browser when it last started.

## Develop

```sh
bun test
bunx tsc --noEmit
```
