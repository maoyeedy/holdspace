# References

Sources behind the speech code; UX sources are in `docs/design.md`, Chrome version findings in `docs/chrome.md`. Links were checked live on 2026-12-11. Prefer the engine's own sources over blog posts.

### Firefox on-device recognition (support removed; branch dev/firefox)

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

- Node server (`node:http`): https://nodejs.org/api/http.html -- TOML: https://github.com/squirrelchat/smol-toml -- `bun test` (dev only): https://bun.sh/docs/cli/test
- Bun development gates: check https://bun.com/docs/runtime/check -- lint https://bun.com/docs/lint -- format https://bun.com/docs/format -- frozen installs https://bun.com/docs/pm/cli/install
- Playwright browser tests: fixtures https://playwright.dev/docs/test-fixtures -- browser API fakes https://playwright.dev/docs/mock-browser-apis -- clock https://playwright.dev/docs/clock -- Puppeteer migration https://playwright.dev/docs/puppeteer -- CI https://playwright.dev/docs/ci
- Minimum Chrome 142: on-device `available()`/`install()`/`processLocally` (MDN BCD says 139, disputed in https://github.com/mdn/browser-compat-data/pull/27901) and `phrases` (https://developer.chrome.com/release-notes/142).
