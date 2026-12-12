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

# Kiosk flow with a fake recognizer in the installed Google Chrome
e2e:
    bun scripts/e2e.ts

# Real on-device recognition of public/sample.wav in the installed Google Chrome
speech-check:
    bun scripts/speech-check.ts

# Real on-device push-to-talk on the kiosk with scripted clips in the installed Google Chrome
ptt-check:
    bun scripts/ptt-check.ts
