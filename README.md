# holdspace

A walk-up feedback stand for playtests, demo days, screenings and shows. The stand shows a few cards -- a game, a topic like Music or Acting, or a prompt like "What worked" -- each with one question. A visitor picks a card, holds SPACE and talks, sees their words live, and presses ENTER. Each answer is one line in `answers.jsonl`, next to the event's `booth.toml`.

Speech is recognised on the computer by Chrome's on-device model. No audio is stored or sent anywhere.

## Requirements

- [Node.js](https://nodejs.org) 22.12 or newer
- Google Chrome 142 or newer (not Chromium, Edge or Firefox), with a working microphone. The stand downloads Chrome's speech model on first run.
- English speech (`lang = "en-US"`): Chrome's on-device model on desktop is English only.
- Tested on Windows 11; macOS and Linux should work but are untested.

## Run

```sh
npx holdspace "Spring Jam"
```

One run serves one event. The name picks the event's folder in your user config folder (`%APPDATA%/holdspace`, `~/Library/Application Support/holdspace` or `~/.config/holdspace`): a new name starts from three example cards, a name used before opens that event again. A name that matches no event asks before creating it, in case of a typo. With no name, `npx holdspace` lists the events there and asks.

The setup page opens in Chrome. Edit the title and the cards (name, question, words the recogniser may mishear; colors come from a palette, or set `color` in `booth.toml`), then **Open booth**. Changes save as you type; an open booth window picks them up by itself once nobody is talking, and an answer started before a change is still kept. One card: no picker. One question per card; to ask two things, make two cards.

`npx holdspace ./my-event` (any path with a `/` or a leading `.`) runs an event folder of your own instead, created from the example if new.

The startup lines show the event's files (`config`, `answers`) and:

- **setup** -- edit the title and cards.
- **booth** -- the stand. Make it full screen (F11).
- **results** -- the answers so far, with a CSV download.
- One link per card, when there are several: `?card=<id>` pins a window to one card, with no picker.

From a clone: `npm install`, then `npm start -- "Spring Jam"`. `PORT=...` changes the port (default 8787); `HOLDSPACE_HOME=...` changes the events folder.

## Keys

| screen | key | does |
|---|---|---|
| pick | 1, 2, ... or click | choose a card |
| ask | hold SPACE | talk; holding again adds more |
| ask | ENTER | send |
| ask | ESC | clear; again: back to the picker |

Every on-screen key can also be clicked. A draft left for 60 s is saved as unsent and the stand resets.

## Troubleshooting

- Wrong or silent microphone: set the default input in your system's sound settings (or Chrome's site settings for the microphone). The stand uses Chrome's default mic.
- Nothing recognised or odd text: open `http://localhost:8787/selftest.html` in the same Chrome window. It checks the Chrome version and the speech model and plays a sample sentence through the recogniser.

## Develop

Needs Bun and just for the tests and scripts: `just --list`. See CLAUDE.md.
