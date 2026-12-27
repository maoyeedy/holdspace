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

# Bun unit tests in src and scripts; browser and process specs run through e2e
test:
    bun test src scripts

# Type-check, lint, format-check, and run unit and browser tests
check:
    bun run check

# push main and publish package.json's version to npm through a GitHub release
release:
    bun scripts/release.ts

# Deterministic kiosk, setup and speech specs in the installed Google Chrome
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
