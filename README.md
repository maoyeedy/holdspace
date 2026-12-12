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

The setup page opens in Chrome. Three steps:

1. Write the cards: a name (a game, a topic like Music, or a prompt) and one question each. The first run starts from three example cards. To ask two things, make two cards.
2. **Open booth**, press F11 for full screen, and leave the computer at the stand.
3. Answers appear on the setup page as they come in, newest first; **Download CSV** saves them all.

Changes save as you type. An open booth picks them up by itself once nobody is talking, and an answer started before a change is still kept. A card's **Open alone** link opens a booth with only that card, for one screen per card.

Next time, `npx holdspace` lists your events and asks which one; `npx holdspace "Spring Jam"` opens it again. Ctrl+C stops the booth; the answers stay.

Where things are kept: each event is a folder in `%APPDATA%/holdspace`, `~/Library/Application Support/holdspace` or `~/.config/holdspace`, holding `booth.toml` (the cards) and `answers.jsonl` (one line per answer). The setup page shows the folder. `npx holdspace ./my-event` (any path with a `/` or a leading `.`) uses a folder of your own instead. A card's color comes from a palette; set `color` in `booth.toml` to pick one.

From a clone: `npm install`, then `npm start -- "Spring Jam"`. `PORT=...` changes the port (default 8787); `HOLDSPACE_HOME=...` changes the events folder.

## Keys

| screen | key | does |
|---|---|---|
| pick | 1-9, 0, -, = or click | choose a card (12 at most) |
| ask | hold SPACE | talk; holding again adds more |
| ask | ENTER | send |
| ask | ESC | clear; again: back to the picker |

Every on-screen key can also be clicked. A draft left for 60 s is saved as unsent and the stand resets.

## Troubleshooting

- Wrong or silent microphone: set the default input in your system's sound settings (or Chrome's site settings for the microphone). The stand uses Chrome's default mic.
- Nothing recognised or odd text: open `http://localhost:8787/selftest.html` in the same Chrome window. It checks the Chrome version and the speech model and plays a sample sentence through the recogniser.

## Develop

Needs Bun and just for the tests and scripts: `just --list`. See CLAUDE.md.
