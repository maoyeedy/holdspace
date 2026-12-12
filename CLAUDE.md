# CLAUDE.md -- booth-feedback

Walk-up feedback stand for demo days and playtests: pick a game, hold SPACE and talk, ENTER sends. Private repo; README.md is the operator's guide, this file is for development.

## Layout

- `booth.example.toml` -- the template: `[[game]]` instances (0 = one general question, 1 = no picker). Operators keep their own `booth.toml` in an event folder outside the repo; `bun start <folder>` creates it from the example. No argument = demo of the example, saved to a temp dir.
- `src/lib.ts` -- pure logic: config parsing, entry validation, CSV. Tested in `src/lib.test.ts`.
- `src/server.ts` -- Bun server on `localhost`; prints Chrome incognito / Firefox private-window commands, `--open` runs the Chrome one (private windows forget the mic permission and `booth.mic`); appends to `<event>.jsonl` next to the config (`resolveBooth` in `lib.ts`; `DATA_DIR` overrides). Feedback never lives in the repo. Also the package `bin`, so `bunx booth-feedback <folder>` works (verified from a packed tarball; not published). Serves `public/` fresh from disk, so front-end edits need only a reload.
- `public/` is plain JavaScript served as is (no build step); `just check` type-checks it with `checkJs` (`public/tsconfig.json`, loose mode) and JSDoc comments. `public/web-speech.d.ts` types the speech API that TypeScript's DOM lib leaves out; without it typos on the recognizer (`rec.stpo()`) pass unchecked.
- `public/speech.js` -- all Web Speech handling (the hard part); `app.js` the kiosk, `selftest.html` (+ `selftest.js`) the per-machine check with an event log and URL flags, `results.html` (+ `results.js`) the reader. Page logic lives in `.js` files, never inline `<script>`, so `just check` covers it.
- `scripts/speech-check.ts` -- real recognition of `public/sample.wav` in the installed Firefox (on-device) or Google Chrome (cloud unless its local pack is installed).
- `scripts/ptt-check.ts` -- real push-to-talk on the kiosk in the installed Firefox/Chrome: fake mic (Web Audio through the `booth.mic` hook), scripted SPACE holds around `scripts/clips/*.wav` (made by `scripts/clips.ps1`), rule words checked exactly, word accuracy loosely. `PTT_WARM=0|1` overrides the session mode (`?warm=` on the kiosk) and `PTT_TRACE=1` prints every recognizer event; each run logs when the session ended after key-up, the shape of a result object and any `speechStartTime` / `speechEndTime`.
- `scripts/firefox-speech/` -- push-to-talk test page for Firefox on-device speech in any language (`just firefox-speech`, `?lang=`; installs the model on a click, shows interim and final text and an event log).
- `scripts/browsers.ts` -- launches the installed Firefox/Chrome through puppeteer-core for both scripts. Playwright's own Firefox 162 reports on-device `unavailable` (no model), so it is not used.
- `public/fonts/` -- Onest, the booth's font (decided; use it for every page and new UI without asking): self-hosted variable woff2 (latin, latin-ext) plus `OFL.txt`, no runtime fetch, works offline.
- `scripts/e2e.ts` -- the whole kiosk flow with a fake `SpeechRecognition`, in the installed Chrome and Firefox. Modes `hidden` and `fallback` guard the kiosk's fault handling and every flow checks the LOCAL / CLOUD label; `E2E_MODES=a,b` runs a subset (the totals are checked on a full run only).

## Commands

Tasks run through `just` (`just --list`). Both browser recipes drive the installed browsers, not downloaded ones. `just speech-check chrome` sends the sample to Google; `firefox` downloads the en-US model each run.

## Speech decisions (verified, keep)

- Firefox (160+) recognition is on-device only. On-device keeps a **warm** session open while a question is on screen, so it is already listening at key-down; that is what keeps the visitor's first word. The push-to-talk rules below say what SPACE does to it. Measured on Firefox 162 / Windows with `just speech-check firefox`, which feeds the audio through a track: a fresh session with audio from t=0 still got every word, so init loss was NOT the cause of the first failed mic test. Through a microphone a fresh session does lose the first word ("The warm session is what keeps the first word", below).
- The first real-mic failure (session opened, ended after 3 s, no results, no error) is unexplained; suspects are the input device and level. The self-test's mic picker and meter exist for that: the picked device is stored in `localStorage` (`booth.mic`) and passed to `start(track)` on both pages.
- `phrases` are set only on-device: Chrome's cloud recognizer fails every session with `phrases-not-supported` (found by `ptt-check chrome`, 2026-12-11).
- Warm sessions are Firefox only (`FIREFOX` in `speech.js`). Chrome on-device kept a warm session too until 2026-12-12: it hears talk before SPACE and finalizes it late, so that talk landed at the start of the answer. Chrome (cloud or local) opens one session per hold.
- Cloud recognition (Chrome without a local pack) uses one session per hold, so audio leaves the laptop only while the key is down. Chrome ends sessions on silence on its own; `onend` restarts while held.
- `processLocally = true` whenever `SpeechRecognition.available({langs, processLocally: true})` says `available`; `install()` needs a user gesture (setup screen button).
- Recognition needs a secure context; `http://localhost` is one, so the server binds `localhost` only.
- Chromium distro builds lack Google API keys: cloud mode fails there. Use Google Chrome.
- Firefox may flush a stray trailing "I" at stream end; `dropStrayI` removes it (Mozilla D349650 pads the flush with silence upstream).
- Firefox gaps as of 162: no `speechstart`/`speechend` events, CPU-only on Windows/Linux, no punctuation, one session per process.
- Firefox 162 recognises `public/sample.wav` word for word through `start(track)` with any mix of `interimResults`, `continuous` and `phrases` (checked one by one). Real-mic quality is still unconfirmed; Chrome is known good.
- The warm session is what keeps the first word. By voice (2026-12-12, kiosk with `?warm=0`) a session per hold in Firefox clipped the first word of every hold. Clips do not show it: `ptt-check firefox` with `PTT_LEAD=0 PTT_GAP=0` keeps every word with and without `PTT_WARM=0`, first text 0.64-0.71 s after the first word either way, and a sample played from a session's first moment through `start(track)` (`selftest.html?sampleWait=0`) scores 100%. Why the track keeps what the microphone loses was not traced.
- Result timestamps (Chrome 159.0.8154.59 and Firefox 162, 2026-12-12): `speechStartTime` / `speechEndTime` sit on `SpeechRecognitionResult`, not on the alternative. Firefox has neither. Chrome's cloud recognizer reports 0 for both; on-device gives real seconds on the session's audio timeline. A session started at key-down has nothing to gate (every start is 0) and warm Chrome on-device failed (`PTT_LOCAL=1 PTT_WARM=1`: every word of the first hold lost), so no timestamp gate is built.
- A microphone that is gone or blocked, or an offline service, gets the error message and nothing more: how a failed session is restarted is the browser's and the system's business, not the stand's. A retry wait was tried and removed as noise (decided 2026-12-12).
- One word on the kiosk's note line says where speech is recognised: LOCAL (the default in both browsers) or CLOUD, only when Chrome cannot use or install its local model. The results page shows the mode the kiosk last used in that browser (`booth.mode` in `localStorage`). Firefox has no cloud recognizer, so a model it cannot use shows the setup screen.

## Push-to-talk UX (hidden behaviour, verified, keep)

What the visitor feels is decided here, not in the CSS. Each rule below fixed a real failure seen by voice; e2e reproduces each one.

- **Each `start()` reloads the model; only the process stays warm.** Firefox's notes (SpeechRecognition.md, "The speech recognition itself" and the start sequence): Parakeet objects live exactly one session; every `start()` runs `RecvInit` -> `GetModelFile` -> `parakeet_capi_load_fd` (`fread`, compile shaders) -> `stream_begin_lang`. What survives a `stop()`/`start()` is the HWInference utility process, kept for `media.webspeech.recognition.idle_shutdown_grace_ms` (5 s). Through a track, audio from t=0 is not lost during that init. Through the microphone, the first word of a session that starts at key-down is clipped (voice test with `?warm=0`, 2026-12-12). That loss is why Firefox keeps a warm session open instead of starting one at key-down; the warm session's own reload after each key-up happens while nobody is being recorded.
- **Release flushes with `stop()`.** Firefox's model withholds an utterance's last word until the next word or the end of the stream proves it complete (Mozilla D324701). A timed tail after key-up never gets it: the word appeared only at the next SPACE press. The spec defines `stop()` for exactly this walkie-talkie case. On release: `stop()`, `onend` commits, the warm session reopens; ENTER awaits that `onend` (`settled()`, capped at 3 s).
- **Never re-read earlier holds.** Firefox can keep a whole session in one growing non-final result, so "first non-final result" at key-down may hold everything said before. A capture tracks the result index plus the words of it already used (`from`/`skip`); a symptom of getting this wrong is the second hold repeating the first.
- **Only words said while SPACE is down are recorded.** A visitor sees the question only after opening the card, then reads it, thinks aloud, talks it over with a friend or asks the developer; none of that is feedback. Chrome showed it in the answer on 2026-12-12. At key-down the capture consumes everything heard; if the warm session holds an unfinished phrase, `hold()` calls `stop()` and drops what that flush delivers (`fence`), because Firefox withholds its last word until more audio comes. `ptt-check firefox` with `PTT_LEAD=0`: no held word lost to that restart.
- **Releasing without ENTER keeps the draft**; ENTER with nothing said sends nothing.
- Before changing timing or flush logic, read the engine's sources and how other push-to-talk clients handle release (References). Two timing guesses (0.9 s tail, 1.2 s quiet window) both failed by voice before the `stop()` fix.

## Kiosk UX (decided, keep)

From the first real demo day (2026-12-11): visitors read the text box as "type here", and long answers spilled below it and off the page. The stand is voice only on purpose: talk first-thought, not weigh words.

- **No text box, no instructions.** The on-screen keys are the instruction: one wide SPACE key (mic glyph, "hold to talk"), centred, going down with the real key and reading "listening" while held. ENTER and ESC appear only once there is text. No back link: ESC on an empty question, a send, or the idle reset returns to the picker. Don't add explanatory copy ("voice only", "press SPACE to ..."); fix the signifier instead.
- **Words flow as captions**, not in a box: interim words lighter, a caret while held, the newest line kept in view and older lines faded out at the top (`.bar` scrolls itself in `render()`). The question shrinks once there is text. e2e `long` guards this.
- **One unprompted motion**: the idle SPACE key dips every few seconds so a passer-by sees what to press; off under reduced motion.
- **One word says where speech is recognised**: LOCAL or CLOUD leads the note line ("No audio is kept. No names."), underlined in cloud mode. No sentence, no explanation.
- **Screens use `#id:not([hidden])`** when they set `display`: an id selector beats `.screen[hidden]` and shows the screen before boot.

Where the ideas come from (checked 2026-12-12):

- Hold-to-talk with release as commit (WhatsApp/Telegram voice messages): https://interfacelineage.com/voice-messages
- Held quasimode: the body holds the state, but it ships no on-screen hint, so draw the key: https://interfacelineage.com/quasimodes-hold-themselves
- Walk-up voice booths: one obvious control and a one-line prompt ("Pick up the phone, leave your message"): https://aaslh.org/the-new-york-historical-societys-talk-to-us-phone-booth/ -- https://www.supermassive.uk/projects/interactive-feedback-booth -- https://www.hoxton.ai/sayso
- Live transcript anatomy (interim vs final, auto-follow): https://ai-patterns.app/patterns/voice/live-transcript
- Big, simple, standard mic signifier (Google Voice Playbook): https://blog.google/innovation-and-ai/technology/next-billion-users/voice-users-playbook/

## Modes

- Root URL = picker flow; `?game=<id|index>` pins one game (`noPicker()` in `app.js`): inline "Sent" in the bar instead of the thank-you screen, idle drafts save and stay.
- One recognition session per browser process: the window closes its session on `blur` and reopens on `focus`; a hidden page (`visibilitychange`, which fires on `document`, not `window`) releases the key and closes the session too.
- `?warm=0|1` overrides the browser's session mode, and `window.__debug`, set before the page loads, receives the recognizer's event log. Both are test switches for `ptt-check`; nothing else uses them. `?warm=0` in Firefox clips the first word by voice, so it is never used at an event.
- The mic picked on the self-test is fetched once, when the kiosk page starts. A microphone changed or unplugged later needs a reload of that page: following device changes was tried and removed as noise (decided 2026-12-12).

## Testing

- `lib.test.ts`: one table-driven test per rule; expected values are literals.
- `selftest.html` step 2 feeds `public/sample.wav` (Windows SAPI voice, 16 kHz mono) into `start(track)` and scores the words: it separates model problems from mic problems. Headless Google Chrome recognised it word for word via cloud.
- `just speech-check firefox|chrome` drives the installed browser (puppeteer-core; Firefox over WebDriver BiDi, throwaway profile, model download prompt bypassed by a test pref) through self-test step 2 and fails under 70% of words. 2026-12-11: both 100%; Firefox appended a stray "yeah".
- e2e modes also cover clicks only, the pinned page, and a long answer staying on the page (`long`). Firefox runs too: it is the booth's browser, and the fakes replace only recognition, not its keys, layout or CSS.
- e2e fakes: `Warm` (separate finals, chatter around the hold; Firefox run only), `Early` (Chrome on-device: talk before the key, still interim at key-down, final after it; Chrome run only), `Growing` (Firefox shape: one growing non-final result, last word withheld until `stop()`; driven by `window.__rec.speak()`), `Cloud`. A new speech bug gets a fake that reproduces it, failing on the old code first.
- Fault fakes: a tab hidden while the key is down, and `available()` returning `unavailable` (CLOUD in Chrome, the setup screen in Firefox). `hidden` was seen failing on the old code and passes by voice.
- `ptt-check` bystander talk ends right at the first key-down by default (`PTT_GAP`); at 1500 ms it never caught the leak. `PTT_LOCAL=1` installs and uses Chrome's on-device pack (click-gestured `install()`); the pre-fix code leaks there at gap 0, not at 300 ms.
- First text appears 0.5-0.8 s after the first word in every path (2026-12-12, `ptt-check` with `PTT_LEAD=0`): Firefox warm or restarted at key-down, Chrome on-device per hold or warm, Chrome cloud. It is the engines' decode delay, not session start; a warm session buys nothing there. What it buys is the first word.
- 2026-12-12, `ptt-check` with `PTT_LEAD=0 PTT_GAP=0`: Firefox warm, Firefox per hold (`PTT_WARM=0`), Chrome cloud and Chrome on-device per hold (`PTT_LOCAL=1`) all pass with every word. These runs feed clips through a track and cannot show the first word that a session per hold loses through a microphone. One Chrome cloud run failed with `network` (first hold empty); two reruns passed and the cause was not traced.
- The 3 s cap in `settled()` is not reached in Chrome: cloud mode ended the session within 57 ms of key-up, and on-device took about 0.5 s from the last word to the final result (its limit is 5 s).
- `speech-check` only scores one clip in one session. `ptt-check` drives the real kiosk push-to-talk path and caught the Chrome phrases bug, but the pre-fix `speech.js` (53c3500, repeat and clipped-word bugs) also passes it, with or without a noise bed: synthetic clips do not reproduce those voice bugs, and neither does a track: the first word lost by a session per hold is only heard by voice. Push-to-talk timing still needs a manual voice test in Firefox.
- Speech can't be unit-tested without a mic: change `speech.js` -> run `bun run e2e`, then the self-test page by voice in both browsers.
- `scripts/e2e.ts` reads `2026-12-11-demo-day.jsonl` in its temp dir: update the name if `event` in `booth.example.toml` changes.

## References

Links were checked live on 2026-12-11. Prefer the engine's own sources over blog posts; for Firefox read the design notes first, then the code and its tests.

### Firefox on-device recognition (the hard part)

- Design notes: lifetimes, start sequence, prefs, testing: https://github.com/mozilla-firefox/firefox/blob/main/dom/media/docs/SpeechRecognition.md
- Source, cross-referenced (fast symbol search, e.g. `SpeechRecognitionParent::ProcessAudioStreaming`): https://searchfox.org/mozilla-central/source/dom/media/webspeech/recognition
- Same tree on GitHub, and its mochitests (real behaviour of `stop()`, endpointing, lifecycle): https://github.com/mozilla-firefox/firefox/tree/main/dom/media/webspeech/recognition/test
- Open bugs, component Core :: Web Speech (check here before assuming a booth bug): https://bugzilla.mozilla.org/buglist.cgi?product=Core&component=Web%20Speech&resolution=---
- On-device meta bug: https://bugzilla.mozilla.org/show_bug.cgi?id=1940906
- Trailing word withheld until next word or end of stream (D324701, Bug 2069285): https://phabricator.services.mozilla.com/D324701
- One final per utterance, interim commits in between: https://github.com/mozilla-firefox/firefox/commit/5a47dd23f8ec
- Utterance ends when the decoder goes quiet: https://github.com/mozilla-firefox/firefox/commit/8a3a6fe4c524
- Stray "I"/"Uh." after `stop()`, flush padded with silence (D349650, Bug 2072639): https://phabricator.services.mozilla.com/D349650
- Logging: `MOZ_LOG=SpeechRecognitionParent:5,SpeechRecognitionBackend:5,SpeechRecognition:5` (from the design notes); how MOZ_LOG and `MOZ_LOG_FILE` work: https://firefox-source-docs.mozilla.org/xpcom/logging.html
- `about:config` prefs named in the notes and patches: `media.webspeech.recognition.idle_shutdown_grace_ms` (process kept 5 s), `.install_on_start`, `.model-download.prompt.testing` (used by `speech-check firefox`), `.endpoint_no_commit_ms` (D324701).

### Spec and API docs

- Web Speech API spec (`stop()` = push-to-talk release): https://webaudio.github.io/web-speech-api/ -- repo https://github.com/webaudio/web-speech-api
- Spec discussion and known gaps: https://github.com/WICG/speech-api/issues (continuous mode ending on silence: https://github.com/WICG/speech-api/issues/99)
- MDN: `SpeechRecognition` https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition, `start()` (takes a `MediaStreamTrack`) https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/start, `stop()` https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/stop, `processLocally` https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally, `available()` https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/available_static, `install()` https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/install_static, `SpeechRecognitionPhrase` https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognitionPhrase
- MDN guide: https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API
- MDN on-device example (`available`/`install`/`processLocally`/phrases): https://github.com/mdn/dom-examples/tree/main/web-speech-api/on-device-speech-color-changer
- Cross-browser test results: https://wpt.fyi/results/speech-api -- support table: https://caniuse.com/speech-recognition

### Chrome

- On-device Web Speech (Chrome 139+): https://groups.google.com/a/chromium.org/g/blink-dev/c/VNOok2dbmHM -- status: https://chromestatus.com/feature/6090916291674112
- Implementation: https://source.chromium.org/chromium/chromium/src/+/main:content/browser/speech/

### Push-to-talk practice elsewhere

- Await `onend` after `stop()` before sending: https://github.com/razi2001/brief/commit/9297a9ef9e177a3795068d8a011b888dc20f080a
- Release as an explicit end of turn: https://developers.deepgram.com/docs/flux/force-end-turn

### Tooling

- Bun server (`Bun.serve`): https://bun.sh/docs/api/http -- `bun test`: https://bun.sh/docs/cli/test -- `Bun.TOML` (booth config): https://bun.sh/docs/runtime/toml
- Why not Playwright's Firefox (patched build, branded Firefox unsupported): https://playwright.dev/docs/browsers
- Puppeteer over WebDriver BiDi (Firefox in e2e and speech-check): https://pptr.dev/webdriver-bidi
