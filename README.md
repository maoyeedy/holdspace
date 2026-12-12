# holdspace

A walk-up feedback stand for playtests, demo days, screenings and shows. Visitors pick a card, hold SPACE and talk, and press ENTER. Their words show up on your setup page.

![A visitor picks a card, holds SPACE while their words appear, and sends](docs/images/answer.webp)

Chrome recognises the speech on the computer itself. No audio is stored or sent anywhere.

## Requirements

- [Node.js](https://nodejs.org) 22.12 or newer
- Google Chrome 142 or newer (not Chromium, Edge or Firefox) and a microphone. The speech model downloads on first run.
- English speech: Chrome's on-device model on desktop is English only.
- Tested on Windows 11; macOS and Linux should work but are untested.

## Run

```sh
npx holdspace "Spring Jam"
```

The setup page opens in Chrome.

![The setup page: cards on the left, answers on the right](docs/images/setup.png)

1. Write the cards: a name (a game, a topic like Music, or a prompt) and one question each, up to 8. To ask two things, make two cards.
2. Click **Open all**, press F11, and leave the computer at the stand. A card's **Open** link shows only that card, for one screen per card.
3. Answers appear on the setup page, newest first. **Download CSV** saves them all.

![The booth: three cards, each with its number key](docs/images/pick.png)

Changes save as you type; an open booth picks them up once nobody is talking. Ctrl+C stops it. Next time, `npx holdspace` lists your events and asks which one.

## Keys

| screen | key | does |
|---|---|---|
| pick | 1-8 or click | choose a card |
| ask | hold SPACE | talk; hold again to add more |
| ask | ENTER | send |
| ask | ESC | clear; again: back to the cards |

A draft left for 60 s is saved as unsent and the stand resets.

## Your data

Each event is a folder in `%APPDATA%/holdspace`, `~/Library/Application Support/holdspace` or `~/.config/holdspace`: `booth.toml` holds the cards, `answers.jsonl` one line per answer. The setup page shows the folder. `npx holdspace ./my-event` uses a folder of your own.

## More

- [Troubleshooting](docs/troubleshooting.md): microphone, recognition, ports
- [Development](docs/development.md): running from a clone, tests, screenshots
