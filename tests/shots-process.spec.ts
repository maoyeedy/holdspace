// Focused regression for scripts/shots.ts cleanup: when the recording fails (ffmpeg cannot write
// answer.webp while a directory with that name exists), the run must still exit nonzero with the
// ffmpeg error and must not leak the frames dir. With KEEP_FRAMES set, a failed run keeps the dir
// and prints its path, so the frames stay findable. Each run gets an isolated temp root.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "./fixtures";

const ROOT = resolve(import.meta.dirname, "..");

/** Frames dirs a shots run creates in its isolated temp root. */
function framesDirs(root: string): string[] {
  return readdirSync(root).filter((d) => d.startsWith("holdspace-frames-"));
}

/** Per-count temp dirs inside the isolated root; the test's own root is excluded by its name. */
function countDirs(root: string): string[] {
  return readdirSync(root).filter((d) => d.startsWith("holdspace-shots-") && !d.startsWith("holdspace-shots-test-"));
}

/** Runs the real shots script into out; resolves with its exit code and combined output. */
function runShots(out: string, env: Record<string, string> = {}) {
  const proc = spawnSync("bun", ["scripts/shots.ts", out], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  if (proc.error) throw proc.error;
  return { exitCode: proc.status, output: proc.stdout + proc.stderr };
}

/** Runs shots into a fresh out dir where ffmpeg cannot write answer.webp (a directory by that
 *  name), so the recording fails at the first ffmpeg call. Returns the frames dirs the run left. */
async function failingRun(env: Record<string, string> = {}) {
  const root = await mkdtemp(join(tmpdir(), "holdspace-shots-test-"));
  const out = join(root, "out");
  await mkdir(out);
  await mkdir(join(out, "answer.webp"));
  const before = new Set(framesDirs(root));
  const beforeCounts = new Set(countDirs(root));
  const run = runShots(out, { ...env, TMPDIR: root, TMP: root, TEMP: root });
  const leaked = framesDirs(root).filter((d) => !before.has(d));
  const leakedCounts = countDirs(root).filter((d) => !beforeCounts.has(d));
  return { root, run, leaked, leakedCounts };
}

test("a failed recording exits nonzero with the ffmpeg error and leaves no temp dirs", async () => {
  test.setTimeout(180_000);
  const { root, run, leaked, leakedCounts } = await failingRun();
  try {
    expect(run.exitCode).toBe(1);
    expect(run.output).toContain("answer.webp");
    expect(leaked).toEqual([]);
    expect(leakedCounts).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("KEEP_FRAMES keeps the frames dir of a failed recording and prints its path", async () => {
  test.setTimeout(180_000);
  const { root, run, leaked, leakedCounts } = await failingRun({ KEEP_FRAMES: "1" });
  try {
    expect(run.exitCode).toBe(1);
    const printed = run.output.match(/holdspace-frames-\w+/)?.[0];
    expect(printed).toBeDefined();
    // The only frames dir the run left is the one it printed, and it is still on disk.
    expect(leaked).toEqual([printed!]);
    expect(existsSync(join(root, printed!))).toBe(true);
    expect(leakedCounts).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
