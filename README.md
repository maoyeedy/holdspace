# holdspace

Spoken feedback for playtests and demo days. Visitors hold SPACE and talk; you read the answers.

![Holding SPACE: the words appear as they are said, then ENTER sends them](docs/images/answer.webp)

No speech model of its own: it uses Chrome's built-in [Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API) in on-device mode, so recognition runs on the computer and no audio is kept or sent.

## Requirements

- [Node.js](https://nodejs.org) 22.12+
- Google Chrome 142+, the first release with on-device speech recognition (`processLocally`) and card hints (`phrases`); it downloads the model on first run

Chrome's on-device model is English only for now.

## Run

```sh
npx holdspace
```

It asks for an event name, then opens the setup page in Chrome.

![The setup page: cards on the left, answers on the right](docs/images/setup.png)

1. Write up to 8 cards, each a name and one question.
2. Click **Open all**, press F11, and leave the computer at the stand.
3. Read the answers as they arrive; **Download CSV** saves them.

![The booth: each card has its number key](docs/images/pick.png)

Edits save as you type and reach an open booth once nobody is talking. Next time, `npx holdspace` lists your events.

## Your data

Each event is a folder in `%APPDATA%/holdspace`, `~/Library/Application Support/holdspace` or `~/.config/holdspace`, with `booth.toml` (the cards) and `answers.jsonl` (the answers).

## More

- [Troubleshooting](docs/troubleshooting.md)
- [Development](docs/development.md)
