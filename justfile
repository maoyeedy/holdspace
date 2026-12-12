# Tasks for booth-feedback. Scripts live in scripts/, named after their recipe.
# Names are <subject>-<verb>; run `just` to list them.
set shell := ["bash", "-cu"]

[private]
default:
    @just --list

# Booth server on http://localhost:8787: event folder or .toml (none = demo, saved to temp); --open = Chrome incognito
[no-exit-message]
[positional-arguments]
run *booth:
    bun src/server.ts "$@"

# Unit tests for src/lib.ts rules
test:
    bun test

# Type-check src/ (TypeScript) and public/ (JavaScript, checkJs with JSDoc types)
check:
    bunx tsc --noEmit && bunx tsc -p public

# Kiosk flow with a fake recognizer in installed browsers: chrome | firefox | (both)
[positional-arguments]
e2e *args:
    bun scripts/e2e.ts "$@"

# Real recognition of public/sample.wav: firefox (on-device) | chrome (sends it to Google)
[positional-arguments]
speech-check browser:
    bun scripts/speech-check.ts "$@"

# Firefox on-device speech test page for any language (?lang=ja-JP) on http://localhost:8796
firefox-speech:
    bun scripts/firefox-speech/serve.ts

# Real push-to-talk on the kiosk with scripted clips: firefox (on-device) | chrome (sends to Google)
[positional-arguments]
ptt-check browser:
    bun scripts/ptt-check.ts "$@"
