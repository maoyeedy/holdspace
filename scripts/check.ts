// Run the repository gate, installing the locked dev dependencies on a fresh clone.
import { existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

async function run(args: string[]): Promise<number> {
  const child = Bun.spawn(args, { cwd: root, env: Bun.env, stdout: "inherit", stderr: "inherit" });
  return await child.exited;
}

async function main(): Promise<number> {
  if (!existsSync(join(root, "node_modules"))) {
    const installed = await run(["bun", "install", "--frozen-lockfile"]);
    if (installed !== 0) return installed;
  }
  for (const args of [
    ["bun", "run", "typecheck"],
    ["bun", "run", "lint"],
    ["bun", "run", "fmt:check"],
    ["bun", "run", "test"],
    ["bun", "run", "e2e"],
  ]) {
    const code = await run(args);
    if (code !== 0) return code;
  }
  return 0;
}

process.exitCode = await main();
