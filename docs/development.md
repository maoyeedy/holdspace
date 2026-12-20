# Development

From a clone: `bun install` with Bun 1.5.0, then `just run`; the published server still runs on Node.js 22.12+. Tests and dev scripts use [Bun](https://bun.com) and [just](https://just.systems); `just --list` shows the recipes.

`just check` and `bun run check` run the same gate: typechecks for `src`, `public` and `scripts` (`src` and `scripts` strict), zero-warning `bun lint`, `bun fmt --check`, and `bun test .`. The gate runs `bun install --frozen-lockfile` when `node_modules` is absent. Run `bun run typecheck`, `bun run lint` or `bun run fmt:check` for one part; `bun fmt --no-script` applies the formatter. CI runs the full gate on every push and pull request. For local hooks, run `git config core.hooksPath .githooks` once: pre-commit checks staged lint and formatting, and pre-push runs the full gate; both skip when Bun is unavailable.

`src/server.js` and `src/lib.js` stay JavaScript because the published Node bin cannot rely on type stripping in `node_modules`. `public/*.js` stays JavaScript because Chrome loads it directly without a build. `public/tsconfig.json` intentionally keeps `strict: false`; browser annotation and null-guard decisions are separate from this toolchain migration. `scripts/clips.ps1` stays PowerShell for Windows SAPI. Bun lint covers JavaScript and TypeScript; CSS, HTML, Markdown, TOML and JSON receive format checks, not lint rules.

README images: `just shots` (needs ffmpeg with libwebp, libvpx and x264) writes them to `shots/`, plus `answer.webm`, `answer.mp4` and `answer.gif` for sharing; copy `kiosk-3.png`, `setup-4.png` and `answer.webp` to `docs/images/` as `pick.png`, `setup.png` and `answer.webp`.

Rules are in `CLAUDE.md`; the reasons behind them in `docs/design.md` and `docs/history.md`.
