# Development

From a clone: `npm install`, then `npm start`. Tests and scripts need [Bun](https://bun.sh) and [just](https://just.systems); `just --list` shows them.

README images: `just shots` (needs ffmpeg with libwebp) writes them to `shots/`; copy `kiosk-3.png`, `setup-4.png` and `answer.webp` to `docs/images/` as `pick.png`, `setup.png` and `answer.webp`.

Rules are in `CLAUDE.md`; the reasons behind them in `docs/design.md` and `docs/history.md`.
