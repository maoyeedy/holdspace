# Publishing (deferred)

Goal: public GitHub repo, and `bunx booth-feedback <folder>` from npm for anyone. Nothing is published yet; the repo is private.

## State (checked 2026-12-11, commit 217f697)

- npm name `booth-feedback` is free (registry 404).
- `package.json` still has `"private": true` (npm refuses to publish). `bin` is `src/server.ts`: Bun-only (shebang, `Bun.serve`, `Bun.TOML`), so `npx`/Node cannot run it.
- `bun pm pack --dry-run` (2026-12-11): 17 files, 0.27 MB, fonts and `public/sample.wav` included. Also ships `public/tsconfig.json` and `public/web-speech.d.ts` (harmless, could be excluded).
- 2026-12-12: Google Chrome 142+ on-device only; Firefox and cloud removed (backup tag `firefox-cloud-2026-12-12`, pushed).
- `bunx` was verified only from a local tarball on Windows.
- README promises `bunx booth-feedback <folder>`, which fails for anyone else until published.
- License: MIT (`LICENSE`, `package.json`); the font keeps its own OFL (`public/fonts/OFL.txt`).
- `git log --all -p` has no line matching api key / secret / password / token.

## Unverified

- Registry `bunx` install on macOS and Linux.
- Voice test of the Chrome-only kiosk after the 2026-12-12 rewrite of `speech.js`.

## Steps

1. Drop `private`, set the version.
2. `bun pm pack`, install the tarball in a temp project, run `bunx booth-feedback`.
3. Make the GitHub repo public, `npm publish` (both off-machine: owner confirms).
