# Development

From a clone: `bun install` with Bun 1.5.0, then `just run`; the published server still runs on Node.js 22.12+. Unit tests and standalone dev scripts use [Bun](https://bun.com), deterministic browser specs use Playwright Test on Node.js, and [just](https://just.systems) drives the recipes; `just --list` shows them.

`just check` and `bun run check` run the same gate: typechecks for `src`, `public`, `scripts` and `tests` (`src`, `scripts` and `tests` strict), zero-warning `bun lint`, `bun fmt --check`, `bun test src`, and the Playwright browser specs. The gate runs `bun install --frozen-lockfile` when `node_modules` is absent. Run `bun run typecheck`, `bun run lint` or `bun run fmt:check` for one part; `bun fmt --no-script` applies the formatter. CI sets up Node.js 22.12+, checks the runner's installed Google Chrome, and runs the full gate on every push and pull request. For local hooks, run `git config core.hooksPath .githooks` once: pre-commit checks staged lint and formatting, and pre-push runs the full gate; both skip when Bun is unavailable.

`just test` runs only the Bun unit tests. `just e2e` runs `tests/*.spec.ts` through Playwright Test against the installed stable Chrome channel; `CHROME=` overrides the executable. Every test gets a fresh temp event and dynamic port, browser exceptions fail the test, and failures keep a screenshot and trace in `test-results/`. `E2E_MODES=flow,crowded just e2e` selects bracketed test tags; malformed or unknown tags fail. The real-model `just speech-check` and `just ptt-check` remain separate hardware/model checks, not part of CI.

`src/server.js` and `src/lib.js` stay JavaScript because the published Node bin cannot rely on type stripping in `node_modules`. `public/*.js` stays JavaScript because Chrome loads it directly without a build. `public/tsconfig.json` intentionally keeps `strict: false`; browser annotation and null-guard decisions are separate from this toolchain migration. `scripts/clips.ps1` stays PowerShell for Windows SAPI. Bun lint covers JavaScript and TypeScript; CSS, HTML, Markdown, TOML and JSON receive format checks, not lint rules.

README images: `just shots` (needs ffmpeg with libwebp, libvpx and x264) writes them to `shots/`, plus `answer.webm`, `answer.mp4` and `answer.gif` for sharing; copy `kiosk-3.png`, `setup-4.png` and `answer.webp` to `docs/images/` as `pick.png`, `setup.png` and `answer.webp`.

Rules are in `CLAUDE.md`; the reasons behind them in `docs/design.md` and `docs/history.md`.
