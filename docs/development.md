# Development

From a clone: `npm install`, then `npm start -- "Spring Jam"`. `PORT=...` changes the port (default 8787); `HOLDSPACE_HOME=...` changes the events folder.

Tests and scripts need [Bun](https://bun.sh) and [just](https://just.systems); `just --list` shows them all:

- `just check` -- type-check `src/` and `public/`
- `just test` -- unit tests for `src/lib.js`
- `just e2e` -- the kiosk flow in the installed Google Chrome with a fake recogniser
- `just speech-check`, `just ptt-check` -- real on-device recognition with recorded clips
- `just shots` -- README screenshots and `answer.webp` from fixed lorem ipsum into `shots/` (needs ffmpeg with libwebp). The README uses `kiosk-3.png`, `setup-4.png` and `answer.webp`, copied to `docs/images/` as `pick.png`, `setup.png` and `answer.webp`.

Rules for contributors and agents are in `CLAUDE.md`; why things are as they are in `docs/history.md` and `docs/design.md`.
