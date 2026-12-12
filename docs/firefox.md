# Firefox and the cloud fallback

The stand runs on Google Chrome's on-device recognizer only. Firefox support and Chrome's cloud fallback were removed on 2026-12-12 to keep one browser, one path and one requirement. The last code with both is tag `firefox-cloud-2026-12-12`; its CLAUDE.md holds every Firefox finding in detail.

## Firefox (160+, on-device)

Pros
- Recognition never leaves the computer, by design: Firefox has no cloud recognizer.
- Open source engine with public design notes, so behaviour can be read instead of guessed.
- No vendor account or component download service involved beyond the model file.

Cons
- Worse by voice than Chrome on the same machine (2026-12-12), and slower on CPU-only Windows and Linux.
- Needed workarounds Chrome does not: a session kept open while a question is on screen (a fresh session clipped the first spoken word), a flush to get the last word of a phrase, and removal of a stray trailing word.
- No punctuation, no speech start/end events, one recognition session per browser process.
- On some setups speech recognition must first be switched on in the browser's settings.

## Chrome cloud fallback

Pros
- Works when the on-device model cannot be installed or run.
- Chrome's cloud service covers many more languages than its desktop on-device model.

Cons
- Audio leaves the computer, which contradicts the stand's "no audio is kept" promise and needs a visible label.
- Needs a network at the venue; one test run failed with a network error that was never explained.
- Game hints (phrases) are rejected by the cloud recognizer.

## Languages

- Chrome desktop on-device: English (en-US) only, per Chromium source (`docs/versions.md`).
- Firefox on-device: language list not checked. Chinese or Japanese support in either Firefox or Chrome's cloud path was never tested here.
- A non-English event is the strongest reason to bring Firefox or the cloud path back. Check the engine's current language list first, then restore from the tag.

## Bringing it back

1. Check that the reason still holds (language need, or Firefox quality by voice on the event laptop).
2. Restore from tag `firefox-cloud-2026-12-12` (speech handling, kiosk boot, e2e fakes, ptt-check and speech-check browser switch).
3. Re-run the voice test in both browsers before an event.
