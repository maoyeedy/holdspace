# holdspace

A walk-up feedback stand for playtests and demo days. A visitor picks the game they played, holds SPACE and talks, sees their words live, and presses ENTER. Each entry is one line in `<event>.jsonl`, saved next to the event's config.

Speech is recognised on the computer by Chrome's on-device model. No audio is stored or sent anywhere.

## Requirements

- [Node.js](https://nodejs.org) 22.12 or newer
- Google Chrome 142 or newer (not Chromium, Edge or Firefox), with a working microphone. The stand downloads Chrome's speech model on first run.
- English speech (`lang = "en-US"`): Chrome's on-device model on desktop is English only.
- Tested on Windows 11; macOS and Linux should work but are untested.

## Run

```sh
npx holdspace ~/booths/demo-day --open
```

A new folder gets a `booth.toml` from the example; edit it and restart to change games (no games -> one general question; one game -> no picker). `--open` opens the booth in a Chrome incognito window; allow the microphone there. With no folder, a demo runs and keeps nothing.

The startup lines show:

- **booth** -- the stand. Make it full screen (F11).
- **results** -- the entries so far, with a CSV download.
- **config**, **saving** -- the files in use.
- One link per game, when there are several: `?game=<id>` pins a window to one game, with no picker.

From a clone: `npm install`, then `npm start -- <folder>`. `PORT=...` changes the port (default 8787); `DATA_DIR=...` changes where entries go.

## Keys

| screen | key | does |
|---|---|---|
| pick | 1, 2, ... or click | choose a game |
| ask | hold SPACE | talk; holding again adds more |
| ask | ENTER | send |
| ask | ESC | clear; again: back to the picker |

Every on-screen key can also be clicked. A draft left for 60 s is saved as unsent and the stand resets.

## Troubleshooting

- Wrong or silent microphone: set the default input in your system's sound settings (or Chrome's site settings for the microphone). The stand uses Chrome's default mic.
- Nothing recognised or odd text: open `http://localhost:8787/selftest.html` in the same Chrome window. It checks the Chrome version and the speech model and plays a sample sentence through the recogniser.

## Develop

Needs Bun and just for the tests and scripts: `just --list`. See CLAUDE.md.
