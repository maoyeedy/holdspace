# Chrome versions and on-device speech

What Google Chrome the stand needs, and what is known about its on-device recognizer. Checked 2026-12-12 against the Web Speech spec, MDN, Chromium source and Chromium bug reports; the stand itself works on Chrome 159 stable, Windows 11, en-US model installed through `install()` after a click. `MIN_CHROME` in `public/speech.js` is the check.

## Why 142

- `phrases` (contextual biasing, the card hints) arrived in Chrome 142 (release notes: https://developer.chrome.com/release-notes/142).
- `available()`, `install()`, `processLocally`: MDN compat data says 139, but ChromeStatus showed 139 as a developer trial behind a flag (https://chromestatus.com/feature/6090916291674112); the BCD dispute (https://github.com/mdn/browser-compat-data/pull/27901) was not opened. 142 covers the full set; the runtime `available()` check covers any rollout gap.
- Pre-release names (`onDeviceWebSpeechAvailable`, `installOnDeviceSpeechRecognition`) exist in spec history only; no evidence a stable Chrome shipped them.

## Platform

- Desktop on-device is English only: Chromium's SODA installer returns only `en-US` (a TODO says "SODA is only available for English right now"). Live Caption's longer language list is not the Web Speech list. Hence `lang = "en-US"`.
- `available()` with `processLocally: true` says `"unavailable"` when the language cannot run locally; `install()` resolves `false` when a language is unsupported or a download fails, and needs a user gesture (transient activation) to start a download.
- Unknown: RAM, disk, CPU (x86-64 vs ARM64) thresholds; Linux, ChromeOS and enterprise-policy behaviour; model download size.

## Privacy

- Spec: `processLocally: true` MUST recognise on the device; no implementation may train on or keep the speech. ChromeStatus: neither audio nor transcript goes to a third-party service in on-device mode.
- Spec: `available()` reports `"downloadable"` until the site calls `install()` (masking); MDN says the same.
- Chrome's enforcement is weaker than the spec: bug 583003030 (an installed pack used by sites and profiles that never called `install()`, Incognito too), 521896368 (`processLocally: false` prefers on-device once installed; routing ignores the mask), 520481800 (cross-profile), 513528117 (Permissions-Policy bypass in `start()`). None shows audio leaving the device with `processLocally: true`.
- SODA installs through the component updater and logs install success/failure histograms; that is install telemetry, not speech.

## Known behaviour

- `phrases` set on a model without biasing fails with `phrases-not-supported`; `processLocally: true` without a usable pack fails with `service-not-allowed`.
- `start(track)` needs a live audio `MediaStreamTrack` (else `InvalidStateError`); the stand uses it only for `ptt-check`.
- Reported in 583003030: on-device sends interim results even with `interimResults: false`, and one alternative regardless of `maxAlternatives`.
- The spec lets Chrome fail a session (`service-not-allowed`) when pages compete for the recognizer.
- Playwright 1.66.1 adds `--no-sandbox` and disables the component updater by default. On Windows 11 with Chrome 159, the sandbox flag made the stand's recorded sample produce no recognition results; filtering it restored the full audio/result sequence and a 100% score on 2026-12-20. The standalone launcher also filters `--disable-component-update` and `--disable-updater-scheduler`, which the previous Puppeteer launcher did not pass, so `install()` can use the component updater. Playwright's performance-class optimization stays enabled.
- Findings from the stand's own testing (session per hold, end on silence, decode delay) are in `docs/history.md`.

## Open questions

- First stable version with the API on by default, and any Finch rollout.
- Languages beyond en-US on desktop; hardware thresholds; Incognito persistence of the model.
- Whether any audio or transcript leaves the device during `install()`.
- Fix state of the four bugs above.
