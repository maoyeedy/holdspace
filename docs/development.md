# Development

From a clone: `bun install`, then `npm start`. Tests and scripts need [Bun](https://bun.sh) and [just](https://just.systems); `just --list` shows them.

README images: `just shots` (needs ffmpeg with libwebp, libvpx and x264) writes them to `shots/`, plus `answer.webm`, `answer.mp4` and `answer.gif` for sharing; copy `kiosk-3.png`, `setup-4.png` and `answer.webp` to `docs/images/` as `pick.png`, `setup.png` and `answer.webp`.

Rules are in `CLAUDE.md`; the reasons behind them in `docs/design.md` and `docs/history.md`.
