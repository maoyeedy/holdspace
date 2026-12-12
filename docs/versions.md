# On-device Web Speech API in desktop Chrome — investigated 2026-12-12

**Scope and limitation:** This is a partial investigation. I opened the Web Speech API spec, MDN pages for `available()` and `phrases`, a ChromeStatus mirror, the blink-dev rename thread, Chromium SODA source files, and several Chromium / Issue Tracker bug reports. I could **not** open the ChromeStatus page itself, the two MDN browser-compat-data PRs (#27901, #28112), or Chrome 139–143 release-note pages directly — those are listed as **unopened** below and are not quoted. No direct evidence was found for several sub-questions; those are marked “no direct evidence found” rather than inferred.

The one fact you already established — works on Chrome 159 stable on Windows 11 with the en-US model installed via `install()` after a user click — is taken as given and not re-derived.

---

## 1. Minimum version

### Verdict: **Medium confidence — 142 is the defensible minimum for the full set you name, 139 is not sufficient for `phrases`**

| Finding | Status | Evidence |
| --- | --- | --- |
| `available()`, `install()`, `processLocally` are listed as Chrome 139 in current MDN/BCD-derived material | **Inference** | A third-party summary states: “According to MDN's browser compatibility data (v8.1.13), `processLocally`, `available()` and `install()` were added in Chrome 139, Edge 139 and Firefox 160.” — **third-party / vendor-derived**, not the BCD PR itself. |
| ChromeStatus mirror lists the feature as “In developer trial (Behind a flag) (Chrome 139)” | **Confirmed** | “Status: In developer trial (Behind a flag) (Chrome 139)” — **official / vendor mirror**, accessed 2026-12-12. This contradicts a plain “shipped by default in 139” reading. |
| Chrome 142 release notes add contextual biasing / phrase list | **Confirmed** | “Web Speech API contextual biasing — This feature enables websites to support contextual biasing for speech recognition by adding a recognition phrase list to the Web Speech API.” — **official / vendor**, Chrome 142 release notes. |
| The original intent-to-ship aimed at desktop 135 | **Confirmed** | “Shipping on desktop 135” — **official / vendor**, blink-dev intent thread. It slipped; that thread alone does not prove when it actually shipped. |
| Old API names existed in spec / WPT / IDL before the rename | **Confirmed** | The spec PR added: “`boolean onDeviceWebSpeechAvailable(DOMString lang);`” and “`boolean installOnDeviceSpeechRecognition(DOMString lang);`” — **official / vendor**, spec history. |
| Finch / feature names in the intent thread used the old names | **Confirmed** | “Finch feature name: InstallOnDeviceSpeechRecognition,OnDeviceWebSpeechAvailable,OnDeviceWebSpeech” — **official / vendor**. |
| A later blink-dev thread says the API shape was finalized and the `webkit` prefix dropped | **Confirmed** | “finalizing the API shape for on-device speech recognition” and “Dropped the ‘webkit’ prefix from the Web Speech API” — **official / vendor**, blink-dev, Feb 2025 thread. |

**What this means for your chosen minimum:**

- For `phrases` / `SpeechRecognitionPhrase`, 142 is directly supported by the Chrome 142 release note above.
- For `available()` / `install()` / `processLocally`, the evidence is **conflicting**: BCD-derived summaries say 139, while the ChromeStatus mirror still shows “developer trial (Behind a flag) (Chrome 139)”. That is exactly the kind of discrepancy that makes a **gradual rollout / Finch gating** plausible, but I found **no direct evidence** of a Finch rollout schedule, percentage, or end date.
- **No direct evidence found** for: whether any stable Chrome ever shipped the old names `installOnDeviceSpeechRecognition` / `onDeviceWebSpeechAvailable` / `mode: "ondevice-only"` to the web, or the exact commit/version where they were renamed. The old names are confirmed in pre-ship spec/WPT/IDL, not in a shipped stable release.
- **Unopened:** MDN BCD PR #27901, MDN BCD PR #28112, chromestatus.com/feature/6090916291674112, developer.chrome.com release notes 139–143. Do not treat the 139-vs-142 BCD dispute as resolved.

**Practical implication:** Keep 142 as the minimum for the full set (`available` + `install` + `processLocally` + `phrases`). Do not claim 139 is safe for production without a runtime feature check.

---

## 2. Platform and hardware

### Verdict: **Low confidence — en-US is the only confidently supported language in the desktop SODA path; most hardware/OS limits are unresolved**

| Finding | Status | Evidence |
| --- | --- | --- |
| Desktop SODA installer returns only en-US | **Confirmed** | Chromium source: “// TODO(crbug.com/40162502): SODA is only available for English right now. // Update this to check available languages. return { kUsEnglishLocale };” — **official / vendor**, Chromium source. |
| SODA constants list a broader default language set for Live Caption, not necessarily Web Speech | **Confirmed** | “`kDefaultEnabledLanguages [] = { "en-US" , "fr-FR" , "it-IT" , "de-DE" , "es-ES" , "ja-JP" , "hi-IN" , "pt-BR" , "ko-KR" , "pl-PL" , "th-TH" , "tr-TR" , "id-ID" , "cmn-Hans-CN" , "cmn-Hant-TW" };`” — **official / vendor**. Do not read this as the Web Speech supported-language list; the desktop installer above is the more specific source and says en-US only. |
| `available()` with `processLocally: true` returns `"unavailable"` when on-device recognition for the language is not supported | **Confirmed** | Spec: “If `processLocally` of *options* is `true`, this means on-device recognition for the language is not supported by the user agent.” — **official / vendor**, Web Speech API spec. |
| `install()` resolves `false` if not all requested languages are supported or an install fails | **Confirmed** | Spec: “The promise resolves to `false` if `options.langs` is empty, if not all of the requested languages are supported, or if any installation attempt for a supported language fails.” — **official / vendor**. |
| Cross-profile / Incognito isolation is broken in reported cases | **Confirmed** | Issue 583003030: “This also happens in a newly created profile and in Incognito.” — **user anecdote / bug report**, Chromium Issue Tracker. |
| A separate Fortify report claims Incognito renderer pipes are routed to the regular profile’s speech service | **Confirmed** | “This POC loads a MojoJS page in an **Incognito** window that calls `media.mojom.SpeechRecognizer.Start` with `on_device=true` … Browser-side instrumentation logs prove the renderer-owned … pipes are forwarded into the **regular `Default` profile's** `ChromeSpeechRecognitionService`” — **third-party / security report**, not a normal web-API repro. |
| MDN says `available()` hides true install status until `install()` is called | **Confirmed** | “To protect user privacy, browsers hide whether a language pack is already on the user's device until the site has called `install()` for that language.” — **official / vendor**, MDN. |

**No direct evidence found** for:
- Minimum RAM, disk size, CPU architecture (x86_64 vs ARM64), or low-end hardware thresholds for `available()`.
- Whether `available()` returns `"unavailable"` specifically on Linux, ARM, ChromeOS, or under enterprise policy.
- Whether the downloaded model persists across Incognito sessions in the normal Web Speech API path. The bug reports show cross-profile *use* / routing anomalies, not a documented persistence guarantee.
- A supported-language list for Web Speech on desktop beyond en-US.

**Do not infer:** The broader Live Caption language list does not prove Web Speech supports those languages.

---

## 3. Privacy

### Verdict: **Medium confidence for the spec promise; Low confidence for Chrome’s actual enforcement, because of the masking/routing bugs below**

| Finding | Status | Evidence |
| --- | --- | --- |
| Spec: `processLocally: true` means recognition **MUST** be performed locally | **Confirmed** | “This attribute, when set to true, indicates a requirement that the speech recognition process *MUST* be performed locally on the user’s device.” — **official / vendor**, spec. |
| Spec: `processLocally: false` means the UA may choose local or remote | **Confirmed** | “If set to false, the user agent can choose between local and remote processing.” — **official / vendor**. |
| Spec: with `processLocally: false`, speech data “might be sent to a remote server” | **Confirmed** | “When `processLocally` is `false`, user speech data might be sent to a remote server for processing” — **official / vendor**. |
| Spec: implementations MUST NOT train/fine-tune on-device models on user speech from this API, or store it for future personalization | **Confirmed** | “Regardless of the value of `processLocally`, implementations *MUST NOT* train or fine-tune on-device speech recognition models on user speech input obtained through this API, or otherwise store user speech input in a way that models can consult in the future” — **official / vendor**. |
| ChromeStatus summary: on-device mode means audio/transcript are not sent to a third-party service | **Confirmed** | “allowing websites to ensure that neither audio nor transcribed speech are sent to a third-party service for processing.” — **official / vendor**, ChromeStatus mirror. |
| Spec: `available()` must mask download status by storage key until `install()` | **Confirmed** | “User agents *MUST* mask the current download status by returning `"downloadable"` from `available()` by default when `processLocally` is `true`, even if the actual underlying language pack is `"available"` or `"downloading"`” — **official / vendor**. |
| Spec: `start()` must treat a masked pack as unavailable for local recognition | **Confirmed** | “the user agent *MUST* treat an on-device language pack whose download masking state is not ‘unmasked’ for the caller’s storage key as not available for local speech recognition.” — **official / vendor**. |
| **But:** a filed bug says Chrome uses the on-device pack for sites that never called `install()`, including new profiles and Incognito | **Confirmed** | “After one site calls `SpeechRecognition.install()`, Chrome uses the on-device (SODA) recognizer for `SpeechRecognition` sessions on **other** sites and in other profiles, even though those sites never called `install()`.” — **user anecdote / bug report**. |
| **But:** a second bug says `processLocally: false` silently prefers on-device once installed, and routing bypasses the masking | **Confirmed** | “Chromium's heuristic is ‘on-device if installed and language supported, else cloud’” and “The routing path does not apply this mask. At `start()`, `on_device_available` comes from … the unmasked, browser-global check.” / — **user anecdote / bug report**. |
| `install()` downloads via component updater / SODA in Chromium code | **Confirmed** | “`component_updater :: RegisterSodaComponent ( g_browser_process -> component_updater (), …`” and “`component_updater :: RegisterSodaLanguageComponent ( g_browser_process -> component_updater (), language , …`” — **official / vendor**, Chromium source. |
| SODA binary / language-pack paths are component-updater directories | **Confirmed** | Windows: `SODAFiles/SODA.dll`; otherwise: `SODAFiles/libsoda.so`; language packs under `SODALanguagePacks` / `SODAModels` — **official / vendor**. |
| SODA install code emits UMA histograms for install success/failure/time | **Confirmed** | “`base :: UmaHistogramBoolean ( kSodaBinaryInstallationResult , true );`” and failure path: “`base :: UmaHistogramBoolean ( kSodaBinaryInstallationResult , false );`” — **official / vendor**. This is **telemetry about installation**, not proof that audio/transcripts are uploaded. |

**What this means:**

- The **spec promise** for `processLocally: true` is strong: local-only, no training/fine-tuning, no cross-origin personalization.
- The **Chrome enforcement** evidence is weaker because the masking/routing bugs above, if reproduced on current stable, mean a site can end up on-device even when it did not ask for it, and the `available()` masking does not reliably predict routing. That is a privacy *consistency* problem, not proof that audio leaves the device when `processLocally: true`.
- **No direct evidence found** for: silent fallback to cloud when `processLocally: true`; exact download size of the Web Speech en-US pack; whether `install()` sends any transcript/audio during download; or a complete telemetry list beyond the SODA install UMA histograms above.
- **Do not infer** a silent cloud fallback from the `processLocally: false` routing bug. The bug is about preferring on-device when `false`, not about falling back to cloud when `true`.

---

## 4. Known issues

### Verdict: **Medium confidence — several real, filed bugs; Low confidence for silence-ending, first-word clipping, latency, and multi-tab behavior**

| Finding | Status | Evidence |
| --- | --- | --- |
| `phrases-not-supported` is a spec error when phrases are set but biasing is unsupported | **Confirmed** | Spec start algorithm: “If this.`phrases`’s `length` is greater than 0 and the user agent does not support contextual biasing: Queue a task to fire an event named error … with its `error` attribute initialized to `phrases-not-supported`” — **official / vendor**. |
| Error definition: model does not support phrases for contextual biasing | **Confirmed** | “*`\"phrases-not-supported\"`* — The speech recognition model does not support phrases for contextual biasing.” — **official / vendor**. |
| `start(MediaStreamTrack)` is in the spec; non-audio or non-live track throws `InvalidStateError` | **Confirmed** | “If *audioTrack*’s `kind` attribute is NOT `"audio"`, throw an `InvalidStateError`” and “If *audioTrack*’s `readyState` attribute is NOT `"live"`, throw an `InvalidStateError`” — **official / vendor**. |
| `start()` with `processLocally: true` and no usable local pack fires `service-not-allowed` | **Confirmed** | Spec: “Queue a task to fire an event named error … with its `error` attribute initialized to `service-not-allowed`” — **official / vendor**. |
| MDN: `start()` after `processLocally: true` without the pack fails with `service-not-allowed` | **Confirmed** | “If you call `start()` after setting `processLocally` to `true` but the correct language pack isn't installed, recognition fails and an `error` event fires with a `service-not-allowed` error code.” — **official / vendor**, MDN. |
| On-device mode reportedly sends interim results even when `interimResults: false` | **Confirmed** | Issue 583003030: “(Separately, on-device mode also sends interim results when `interimResults = false`; I'll file that as its own bug.)” — **user anecdote / bug report**. |
| On-device mode reportedly returns only one alternative even with `maxAlternatives = 5` | **Confirmed** | “it returns only one alternative even with `maxAlternatives = 5`, and those sites have no way to opt out.” — **user anecdote / bug report**. |
| Permissions-Policy bypass in `start()` reported | **Confirmed** | “`SpeechRecognition.start()` checks **neither** and unconditionally sends `on_device=true` to the browser” and “Result: a cross-origin iframe that the embedder has denied … still requests and — when SODA is installed profile-wide — obtains on-device speech recognition.” — **third-party / security report**. |
| `install()` requires transient activation when it would initiate a download | **Confirmed** | Spec: “The promise is rejected with a `NotAllowedError` if the call would initiate a download but the calling `Window` does not have transient activation.” — **official / vendor**. This matches your established “after a user click” requirement. |
| Spec allows resource-exhaustion failures for concurrent use | **Confirmed** | “User agents *SHOULD* ensure that one web page’s use of on-device speech recognition does not overly interfere with another web page’s use of the API … If necessary … the user agent *MAY* cause speech recognition operations to fail (e.g., by firing a `SpeechRecognitionErrorEvent` with `service-not-allowed`).” — **official / vendor**. |

**No direct evidence found** for:
- Sessions ending on silence specifically in on-device `continuous` mode.
- `start(MediaStreamTrack)` failing specifically with a non-default microphone in Chrome desktop.
- First-word clipping, latency numbers, or multiple tabs/windows sharing the recognizer in the on-device path.
- `install()` failure modes beyond the spec’s `false` resolution and the generic component-updater error path.

**Do not infer** those from the general Web Speech “continuous stops after silence” anecdotes about cloud recognition; the on-device SODA path needs its own repro.

---

## What remains unknown

- Whether stable Chrome 139, 140, 141, or 142 was the first version where `available()` / `install()` / `processLocally` were enabled **by default with no flag and no Finch gating**.
- Whether there was a gradual Finch rollout, and if so its percentages / end date.
- Whether any stable Chrome shipped the old names `installOnDeviceSpeechRecognition` / `onDeviceWebSpeechAvailable` / `mode: "ondevice-only"`.
- The exact content of MDN BCD PR #27901 and PR #28112 — **unopened**, so the 139-vs-142 BCD dispute is unresolved.
- Supported Web Speech languages beyond en-US on desktop Chrome; CPU/RAM/disk thresholds; ARM64 vs x86_64 behavior; Linux / ChromeOS / enterprise-policy behavior.
- Whether the downloaded model persists across Incognito sessions in the normal API path.
- Exact download size of the Web Speech en-US pack and SODA binary.
- Whether `processLocally: true` ever silently falls back to cloud in Chrome, and whether any audio/transcript leaves the device in that mode.
- Full telemetry for Web Speech beyond SODA install UMA histograms.
- On-device-specific repros for: silence-ending in continuous mode, non-default microphone via `start(MediaStreamTrack)`, first-word clipping, latency, and multi-tab/window sharing.
- Current status / fix state of the filed bugs: 583003030 (masking), 521896368 (routing), 520481800 (cross-profile), 513528117 (Permissions-Policy).
