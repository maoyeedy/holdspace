# Firefox

The stand runs on Google Chrome's on-device recognizer only. Firefox support and Chrome's cloud fallback were removed on 2026-12-12 to keep one browser, one path and one requirement. The last code with both is branch `dev/firefox`; its CLAUDE.md holds every Firefox finding in detail. Sources below were checked 2026-12-12 (Mozilla release notes, Bugzilla, Mozilla Support, NVIDIA model cards) unless marked as our own testing.

## Why not Firefox (yet)

- English is the stand's language, and by voice Chrome 159 on-device was clearly more accurate than Firefox 162 on the same laptop (our testing; no published head-to-head exists).
- Firefox needed workarounds Chrome does not: a warm session kept open while a question is on screen (a session started at key-down clipped the first spoken word, by voice), a `stop()` flush to get the last word, and removal of a stray trailing word. Each is more code in `speech.js` and more to test by voice.
- One browser means one requirement on the setup screen, one e2e run and one voice test before an event.

What would change this: a non-English event. Firefox 160+ recognises up to 40 languages on the device; Chrome's desktop on-device model is English only (`docs/chrome.md`).

## Versions

- 157: enterprise policy `AIControls` gained a `SpeechRecognition` option (allow or block, lockable): https://firefox-admin-docs.mozilla.org/release-notes/version/firefox-157/
- 158: on-device recognition in Nightly only, desktop only, behind `media.webspeech.recognition.enable` (Bug 2069803): https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/158
- 160: on by default on desktop, 40 languages, no Android, no cloud recognition (Bug 2080908): https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/160
- 161-163: no speech recognition change in the developer notes. No evidence of a staged rollout or experiment.

## Engine

- English: a ~140 MB English model (NVIDIA Parakeet Realtime EOU 120M upstream, no punctuation or capitals). Other languages: one ~785 MB multilingual model (NVIDIA Nemotron ASR streaming 0.6B, language-ID conditioned). Firefox asks before downloading a model: https://support.mozilla.org/en-US/kb/speech-recognition-firefox
- Runs in a utility process (HWInference; a separate one for web content since 159, Bug 2070199). Every `start()` reloads the model; the process stays for `media.webspeech.recognition.idle_shutdown_grace_ms` (5 s). Design notes: https://github.com/mozilla-firefox/firefox/blob/main/dom/media/docs/SpeechRecognition.md
- Uses the GPU "when it can" (Support). Mozilla's perf runs (Bug 2069895): Windows 11 i5 CPU, English first result 474 ms, 4.7x real time, 155 MB; multilingual first result 722 ms, 2.7x, 811 MB. macOS (Metal) over 10x real time, first word ~180 ms English, ~500 ms multilingual.
- Gaps seen in 162 (our testing): no `speechstart`/`speechend`, no `speechStartTime`/`speechEndTime`, no punctuation in English, one session per process. Punctuation control (`unspokenPunctuation`) is an open enhancement (Bug 2089649).

## Bugs

- Last word withheld until the next word or the end of the stream; multilingual model has no end-of-utterance token, so silence endpointing was added. Fixed in 158, verified (Bug 2069285, D324701). Push-to-talk still needs `stop()` on release.
- Stray "I" or "Uh." after `stop()` soon after an endpointing cut (flush with no right context). Open, assigned, P5 (Bug 2072639, D349650).
- First word clipped by a session started at key-down: our voice testing only, not through a track; no Mozilla bug found.
- No bug found for `start(MediaStreamTrack)`, `phrases` or macOS-specific recognition. Bug list: https://bugzilla.mozilla.org/buglist.cgi?product=Core&component=Web%20Speech&resolution=---

## Languages

- 40 locales advertised. Upstream, 32 transcribe out of the box (19 "transcription-ready", 13 "broad-coverage") and 8 are "adaptation-ready" (need fine-tuning); whether Firefox offers all 40 is unknown: https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b
- Japanese and Korean are transcription-ready; Mandarin (zh-CN) is broad-coverage, upstream CER about 19-21%. English upstream WER 7.9-9.4% (multilingual) and 9.3% (Parakeet EOU); Mozilla publishes no accuracy for its quantized builds.
- Mozilla: "Recognition quality varies by language". No public roadmap for more languages.
- To see which languages the installed Firefox accepts, ask per locale on any `http://localhost` or https page, in the DevTools console: `for (const l of ["zh-CN", "ja-JP"]) console.log(l, await SpeechRecognition.available({ langs: [l], processLocally: true }))`. `"downloadable"` or `"available"` means supported, `"unavailable"` not. Until `install()` runs, a supported language reads `"downloadable"` whether or not its model is on disk (masking), and it says nothing about quality: only a voice test does. On branch `dev/firefox`, `just firefox-speech` (`scripts/firefox-speech/`) serves a push-to-talk test page for any language (`?lang=`; installs the model on a click, shows interim and final text and an event log); by voice, zh-CN worked well on Firefox 162 (2026-12-12).

## Chrome cloud fallback (also removed)

- Pro: works where the on-device model cannot; many more languages.
- Con: audio leaves the computer, against the stand's "no audio is kept"; needs a network (one test run failed with an unexplained `network` error); rejects `phrases` (`phrases-not-supported`).

## Bringing Firefox back

1. Check the reason holds: a non-English event, or Firefox by voice on the event laptop as good as Chrome.
2. Check the language is in the transcription-ready or broad-coverage tiers and test it by voice; Mandarin quality is the weakest of the large languages.
3. Restore from branch `dev/firefox` (speech handling with the warm session, kiosk boot, e2e fakes, ptt-check and speech-check browser switch), drop `dropStrayI` only if Bug 2072639 is fixed.
4. Voice test in both browsers before an event.

## Unknown

- Whether all 40 locales are exposed, and what `available()` says for an adaptation-ready one.
- The model download channel; whether GPU or NPU acceleration runs on Windows or Linux.
- Whether 163+ adds speech events, timestamps or several sessions per process.
- Any Firefox-vs-Chrome accuracy benchmark.
