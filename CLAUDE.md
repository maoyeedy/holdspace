# CLAUDE.md -- booth-feedback

Walk-up feedback stand for demo days and playtests: pick a game, hold SPACE and talk, ENTER sends. Private repo; README.md is the operator's guide, this file is for development.

## Layout

- `booth.toml` -- the booth: `[[game]]` instances (0 = one general question, 1 = no picker). The only file an operator edits.
- `src/lib.ts` -- pure logic: config parsing, entry validation, CSV. Tested in `src/lib.test.ts`.
- `src/server.ts` -- Bun server on `localhost`; appends to `data/<event>.jsonl` (`DATA_DIR` overrides). Serves `public/` fresh from disk, so front-end edits need only a reload.
- `public/speech.js` -- all Web Speech handling (the hard part); `app.js` the kiosk, `selftest.html` the per-machine check with an event log and URL flags, `results.html` the reader.
- `scripts/firefox-check.ts` -- real on-device recognition in the installed Firefox on `public/sample.wav`.
- `public/fonts/` -- self-hosted Onest variable font (latin, latin-ext) plus `OFL.txt`; no runtime fetch from Google, the booth works offline.
- `scripts/e2e.ts` -- the whole kiosk flow in Google Chrome with a fake `SpeechRecognition`, both speech modes.

## Commands

```sh
bun start            # http://localhost:8787
bun test             # lib rules
bunx tsc --noEmit    # src/ only; public/ is plain JS
bun run e2e          # needs Google Chrome installed (Playwright channel "chrome")
```

## Speech decisions (verified, keep)

- Firefox (160+) recognition is on-device only. On-device keeps a **warm** session open while a question is on screen (no start latency at key-down); the push-to-talk rules below say what SPACE does to it. Measured on Firefox 162 / Windows with `bun run firefox-check`: a fresh session with audio from t=0 still got every word, so init loss was NOT the cause of the first failed mic test.
- The first real-mic failure (session opened, ended after 3 s, no results, no error) is unexplained; suspects are the input device and level. The self-test's mic picker and meter exist for that: the picked device is stored in `localStorage` (`booth.mic`) and passed to `start(track)` on both pages.
- Cloud recognition (Chrome without a local pack) uses one session per hold, so audio leaves the laptop only while the key is down. Chrome ends sessions on silence on its own; `onend` restarts while held.
- `processLocally = true` whenever `SpeechRecognition.available({langs, processLocally: true})` says `available`; `install()` needs a user gesture (setup screen button).
- Recognition needs a secure context; `http://localhost` is one, so the server binds `localhost` only.
- Chromium distro builds lack Google API keys: cloud mode fails there. Use Google Chrome.
- Firefox may flush a stray trailing "I" at stream end; `dropStrayI` removes it.
- Firefox gaps as of 162: no `speechstart`/`speechend` events, CPU-only on Windows/Linux, no punctuation, one session per process.
- Firefox 162 recognises `public/sample.wav` word for word through `start(track)` with any mix of `interimResults`, `continuous` and `phrases` (checked one by one). Real-mic quality is still unconfirmed; Chrome is known good.

## Push-to-talk UX (hidden behaviour, verified, keep)

What the visitor feels is decided here, not in the CSS. Each rule below fixed a real failure seen by voice; e2e reproduces each one.

- **Each `start()` reloads the model; only the process stays warm.** Firefox's notes (SpeechRecognition.md, "The speech recognition itself" and the start sequence): Parakeet objects live exactly one session; every `start()` runs `RecvInit` -> `GetModelFile` -> `parakeet_capi_load_fd` (`fread`, compile shaders) -> `stream_begin_lang`. What survives a `stop()`/`start()` is the HWInference utility process, kept for `media.webspeech.recognition.idle_shutdown_grace_ms` (5 s). The fresh-session measurement above says audio from t=0 is not lost during that init, so the reload costs latency of the first text, not words.
- **Release flushes with `stop()`.** Firefox's model withholds an utterance's last word until the next word or the end of the stream proves it complete (Mozilla D324701). A timed tail after key-up never gets it: the word appeared only at the next SPACE press. The spec defines `stop()` for exactly this walkie-talkie case. On release: `stop()`, `onend` commits, the warm session reopens; ENTER awaits that `onend` (`settled()`, capped at 3 s).
- **Never re-read earlier holds.** Firefox can keep a whole session in one growing non-final result, so "first non-final result" at key-down may hold everything said before. A capture tracks the result index plus the words of it already used (`from`/`skip`); a symptom of getting this wrong is the second hold repeating the first.
- **Keep a phrase already in progress at key-down.** Visitors start talking a beat before the key goes down; the capture starts at the first non-final result, not at the next result.
- **Audio leaves the laptop only while held** in cloud mode (one session per hold).
- **Drop the stray trailing "I"** Firefox can flush at stream end (`dropStrayI`; Mozilla D349650 pads the flush with silence upstream).
- **Releasing without ENTER keeps the draft**; ENTER with nothing said sends nothing.
- Before changing timing or flush logic, read the engine's sources and how other push-to-talk clients handle release (References). Two timing guesses (0.9 s tail, 1.2 s quiet window) both failed by voice before the `stop()` fix.

## Modes

- Root URL = picker flow; `?game=<id|index>` pins one game (`noPicker()` in `app.js`): inline "Sent" in the bar instead of the thank-you screen, idle drafts save and stay.
- One recognition session per browser process: the window closes its session on `blur` and reopens on `focus`.

## Testing

- `lib.test.ts`: one table-driven test per rule; expected values are literals.
- `selftest.html` step 2 feeds `public/sample.wav` (Windows SAPI voice, 16 kHz mono) into `start(track)` and scores the words: it separates model problems from mic problems. Headless Google Chrome recognised it word for word via cloud.
- `bun run firefox-check` drives the installed Firefox (puppeteer-core, WebDriver BiDi, throwaway profile, model download prompt bypassed by a test pref) through self-test step 2 and fails under 70% of words. It downloads the en-US model each run.
- e2e fakes: `Warm` (separate finals, chatter around the hold), `Growing` (Firefox shape: one growing non-final result, last word withheld until `stop()`; driven by `window.__rec.speak()`), `Cloud`. A new speech bug gets a fake that reproduces it, failing on the old code first.
- `firefox-check` only scores one clip in one session: it cannot catch push-to-talk timing bugs. Those need a manual voice test in Firefox.
- Speech can't be unit-tested without a mic: change `speech.js` -> run `bun run e2e`, then the self-test page by voice in both browsers.
- `scripts/e2e.ts` reads `data/2026-12-11-demo-day.jsonl` in its temp dir: update the name if `event` in `booth.toml` changes.

## References

- Firefox implementation notes: https://github.com/mozilla-firefox/firefox/blob/main/dom/media/docs/SpeechRecognition.md
- MDN SpeechRecognition: https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition
- MDN on-device example (`available`/`install`/`processLocally`/phrases): https://github.com/mdn/dom-examples/tree/main/web-speech-api/on-device-speech-color-changer
- Chrome on-device Web Speech (Chrome 139+): https://groups.google.com/a/chromium.org/g/blink-dev/c/VNOok2dbmHM
- Chrome continuous-mode ending on silence: https://github.com/WICG/speech-api/issues/99
- Web Speech spec, `stop()` as the push-to-talk release: https://webaudio.github.io/web-speech-api/
- Firefox withholds the trailing word until next word or end of stream (D324701, Bug 2069285): https://phabricator.services.mozilla.com/D324701
- Firefox emits one final per utterance, interim commits in between: https://github.com/mozilla-firefox/firefox/commit/5a47dd23f8ec
- Firefox ends an utterance when the decoder goes quiet: https://github.com/mozilla-firefox/firefox/commit/8a3a6fe4c524
- Firefox stray "I"/"Uh." after `stop()`, flush padded with silence (D349650, Bug 2072639): https://phabricator.services.mozilla.com/D349650
- On-device Web Speech meta bug: https://bugzilla.mozilla.org/show_bug.cgi?id=1940906
- Same release-flush pattern elsewhere: await `onend` after `stop()` (https://github.com/razi2001/brief/commit/9297a9ef9e177a3795068d8a011b888dc20f080a), force end of turn on release (https://developers.deepgram.com/docs/flux/force-end-turn)
- Onest font (OFL 1.1): https://github.com/googlefonts/onest
