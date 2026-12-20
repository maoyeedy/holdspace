// Run the deterministic browser specs in the installed Google Chrome through Playwright Test.
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const only = (Bun.env.E2E_MODES ?? "")
  .split(",")
  .map((mode) => mode.trim())
  .filter(Boolean);
const invalid = only.filter((mode) => !/^[a-z][a-z0-9-]*$/.test(mode));
if (invalid.length) {
  console.error(`E2E_MODES expects comma-separated lowercase tags (for example growing,flow); got: ${invalid.join(", ")}`);
  process.exit(1);
}

const args = ["bunx", "--no-install", "playwright", "test", "--config", join(root, "playwright.config.ts")];
if (only.length) args.push("--grep", `\\[(${only.join("|")})\\]`);
const child = Bun.spawn(args, { cwd: root, env: Bun.env, stdout: "inherit", stderr: "inherit" });
process.exitCode = await child.exited;
