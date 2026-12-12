# Publishing

Goal: public GitHub repo, and `bunx booth-feedback <folder>` from npm. Not published yet; the repo is private.

## Ready (checked 2026-12-12)

- npm name `booth-feedback` was free on 2026-12-11 (registry 404); recheck before publishing.
- `package.json` has no `private` flag; version 0.1.0; `bin` is `src/server.ts` (Bun only: `Bun.serve`, `Bun.TOML`).
- `bun pm pack`: 19 files, 0.27 MB; `public/tsconfig.json` and `public/web-speech.d.ts` excluded.
- Tarball installed in a temp project on Windows: `bunx booth-feedback ev` created `ev/booth.toml` and served the booth.
- Voice test of the Chrome-only kiosk on a real microphone: done by the owner 2026-12-12.
- Google Chrome 142+ on-device only (`docs/versions.md`); Firefox and cloud in tag `firefox-cloud-2026-12-12`.
- License: MIT; the font keeps its OFL (`public/fonts/OFL.txt`).
- `git log --all -p` had no line matching api key / secret / password / token (2026-12-11).

## Unverified

- Registry `bunx` on macOS and Linux.

## Steps (off-machine: owner runs or confirms)

1. Make the GitHub repo public.
2. `npm publish`.
