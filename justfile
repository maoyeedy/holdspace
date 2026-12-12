# Tasks for holdspace. Scripts live in scripts/, named after their recipe.
# Names are <subject>-<verb>; run `just` to list them.
set shell := ["bash", "-cu"]

[private]
default:
    @just --list

# Booth server on http://localhost:8787: an event name, a folder or a .toml (none = ask)
[no-exit-message]
[positional-arguments]
run *booth:
    node src/server.js "$@"

# Unit tests for src/lib.js rules
test:
    bun test

# Type-check src/ and public/ (JavaScript, checkJs with JSDoc types)
check:
    bunx tsc --noEmit && bunx tsc -p public

# Kiosk flow with a fake recognizer in the installed Google Chrome
e2e:
    bun scripts/e2e.ts

# README screenshots from fixed lorem: setup and kiosk with 2, 3, 4 and 8 cards (default dir shots/)
[positional-arguments]
shots *dir:
    bun scripts/shots.ts "$@"

# Real on-device recognition of public/sample.wav in the installed Google Chrome
speech-check:
    bun scripts/speech-check.ts

# Real on-device push-to-talk on the kiosk with scripted clips in the installed Google Chrome
ptt-check:
    bun scripts/ptt-check.ts

# Firefox on-device speech test page on http://localhost:8796 (?lang=ja-JP); dev only, open it in Firefox
firefox-speech:
    bun dev/firefox-speech/serve.ts
