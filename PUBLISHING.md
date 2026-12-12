# Publishing

Goal: public GitHub repo, and `npx holdspace "<event name>"` from npm. Not published yet; the repo is private.

## Ready (checked 2026-12-12)

- npm name `holdspace` was free on 2026-12-12 (registry 404); recheck before publishing.
- `package.json` has no `private` flag; version 0.1.0; `bin` is `src/server.js` (Node 22.12+, one dependency: `smol-toml`).
- Voice test of the Chrome-only kiosk on a real microphone: done by the owner 2026-12-12.
- Google Chrome 142+ on-device only (`docs/versions.md`); Firefox and cloud in tag `firefox-cloud-2026-12-12`.
- License: MIT; the font keeps its OFL (`public/fonts/OFL.txt`).
- `git log --all -p` had no line matching api key / secret / password / token (2026-12-11).

## Unverified

- Registry `npx` on macOS and Linux.

## Steps (off-machine: owner runs or confirms)

1. Make the GitHub repo public.
2. `npm publish`.
