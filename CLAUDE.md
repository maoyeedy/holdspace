# CLAUDE.md -- booth-feedback

Walk-up feedback stand for demo days and playtests: pick a game, hold SPACE and talk, ENTER sends. Private repo; README.md is the operator's guide, this file is for development.

## Layout

- `booth.toml` -- the booth: `[[game]]` instances (0 = one general question, 1 = no picker). The only file an operator edits.
- `src/lib.ts` -- pure logic: config parsing, entry validation, CSV. Tested in `src/lib.test.ts`.
- `src/server.ts` -- Bun server on `localhost`; appends to `data/<event>.jsonl` (`DATA_DIR` overrides). Serves `public/` fresh from disk, so front-end edits need only a reload.
- `public/speech.js` -- all Web Speech handling (the hard part); `app.js` the kiosk, `selftest.html` the per-machine check with an event log and URL flags, `results.html` the reader.
- `scripts/firefox-check.ts` -- real on-device recognition in the installed Firefox on `public/sample.wav`.
- `scripts/e2e.ts` -- the whole kiosk flow in Google Chrome with a fake `SpeechRecognition`, both speech modes.

## Commands

```sh
bun start            # http://localhost:8787
bun test             # lib rules
bunx tsc --noEmit    # src/ only; public/ is plain JS
bun run e2e          # needs Google Chrome installed (Playwright channel "chrome")
```

## Speech decisions (verified, keep)

- Firefox (160+) recognition is on-device only; its design notes say it loads the model at every `start()` (Firefox tree `dom/media/docs/SpeechRecognition.md`). On-device therefore keeps a **warm** session open while a question is on screen; SPACE down keeps results from the first non-final one, SPACE up calls `stop()` and `onend` commits, then the session reopens. `stop()` is required: Firefox's model withholds an utterance's last word until the next word or end of stream (Mozilla D324701), so a timed tail loses it. ENTER waits for that `onend`. Firefox can keep the whole session in one growing non-final result, so a capture also skips the words of it already used. Measured on Firefox 162 / Windows with `bun run firefox-check`: a fresh session with audio from t=0 still got every word, so init loss was NOT the cause of the first failed mic test; the warm session stays because it costs nothing and removes start latency.
- The first real-mic failure (session opened, ended after 3 s, no results, no error) is unexplained; suspects are the input device and level. The self-test's mic picker and meter exist for that: the picked device is stored in `localStorage` (`booth.mic`) and passed to `start(track)` on both pages.
- Cloud recognition (Chrome without a local pack) uses one session per hold, so audio leaves the laptop only while the key is down. Chrome ends sessions on silence on its own; `onend` restarts while held.
- `processLocally = true` whenever `SpeechRecognition.available({langs, processLocally: true})` says `available`; `install()` needs a user gesture (setup screen button).
- Recognition needs a secure context; `http://localhost` is one, so the server binds `localhost` only.
- Chromium distro builds lack Google API keys: cloud mode fails there. Use Google Chrome.
- Firefox may flush a stray trailing "I" at stream end; `dropStrayI` removes it.
- Firefox gaps as of 162: no `speechstart`/`speechend` events, CPU-only on Windows/Linux, no punctuation, one session per process.
- Firefox 162 recognises `public/sample.wav` word for word through `start(track)` with any mix of `interimResults`, `continuous` and `phrases` (checked one by one). Real-mic quality is still unconfirmed; Chrome is known good.

## Modes

- Root URL = picker flow; `?game=<id|index>` pins one game (`noPicker()` in `app.js`): inline "Sent" in the bar instead of the thank-you screen, idle drafts save and stay.
- One recognition session per browser process: the window closes its session on `blur` and reopens on `focus`.

## Testing

- `lib.test.ts`: one table-driven test per rule; expected values are literals.
- `selftest.html` step 2 feeds `public/sample.wav` (Windows SAPI voice, 16 kHz mono) into `start(track)` and scores the words: it separates model problems from mic problems. Headless Google Chrome recognised it word for word via cloud.
- `bun run firefox-check` drives the installed Firefox (puppeteer-core, WebDriver BiDi, throwaway profile, model download prompt bypassed by a test pref) through self-test step 2 and fails under 70% of words. It downloads the en-US model each run.
- Speech can't be unit-tested without a mic: change `speech.js` -> run `bun run e2e`, then the self-test page by voice in both browsers.
- `scripts/e2e.ts` reads `data/2026-12-11-demo-day.jsonl` in its temp dir: update the name if `event` in `booth.toml` changes.

## References

- Firefox implementation notes: https://github.com/mozilla-firefox/firefox/blob/main/dom/media/docs/SpeechRecognition.md
- MDN SpeechRecognition: https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition
- MDN on-device example (`available`/`install`/`processLocally`/phrases): https://github.com/mdn/dom-examples/tree/main/web-speech-api/on-device-speech-color-changer
- Chrome on-device Web Speech (Chrome 139+): https://groups.google.com/a/chromium.org/g/blink-dev/c/VNOok2dbmHM
- Chrome continuous-mode ending on silence: https://github.com/WICG/speech-api/issues/99
