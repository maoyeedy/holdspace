// Pushes main and publishes package.json's version to npm through a GitHub release.
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const repo = "maoyeedy/holdspace";

function fail(message: string): never {
  process.stderr.write(`FAIL: ${message}\n`);
  process.exit(1);
}

function run(command: string[]): void {
  const { status } = spawnSync(command[0], command.slice(1), { cwd: root, stdio: "inherit", windowsHide: true });
  if (status !== 0) fail(command.join(" "));
}

function read(command: string[]): string {
  const { status, stdout, stderr } = spawnSync(command[0], command.slice(1), { cwd: root, encoding: "utf8", windowsHide: true });
  if (status !== 0) fail(`${command.join(" ")}\n${stderr}`);
  return stdout.trim();
}

/** npm-style y/N prompt; Enter, EOF, or anything but y/yes declines. */
function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    let answered = false;
    rl.question(`${question} (y/N) `, (answer) => {
      answered = true;
      rl.close();
      resolve(/^y(es)?$/i.test(answer.trim()));
    });
    rl.once("close", () => {
      if (!answered) resolve(false);
    });
  });
}

if (read(["git", "branch", "--show-current"]) !== "main") fail("not on main");
if (read(["git", "status", "--porcelain"])) fail("uncommitted changes; commit them first");
const { version } = await Bun.file(`${root}/package.json`).json();
const tag = `v${version}`;
if (read(["git", "ls-remote", "--tags", "origin", tag])) {
  fail(`${tag} exists; next: raise the version in package.json`);
}
if (!(await confirm("Push main and publish to npm?"))) {
  console.log("Aborted.");
  process.exit(0);
}
run(["git", "push", "origin", "main"]);
run(["gh", "release", "create", tag, "--repo", repo, "--target", "main", "--title", tag, "--generate-notes"]);

// The release only starts the publish workflow, so wait for npm's answer.
const find = ["gh", "run", "list", "--repo", repo, "--workflow", "npm-publish.yml", "--branch", tag];
let id = "";
for (let i = 0; i < 15 && !id; i++) {
  await Bun.sleep(2000);
  id = read([...find, "--json", "databaseId", "--jq", ".[0].databaseId // empty"]);
}
if (!id) fail(`no publish run for ${tag}; next: gh run list --repo ${repo}`);
const watch = ["gh", "run", "watch", id, "--repo", repo, "--exit-status", "--compact"];
const watched = spawnSync(watch[0], watch.slice(1), { stdio: "inherit", windowsHide: true });
if (watched.status !== 0) {
  fail(`npm did not get ${version}; next: fix the cause, then gh run rerun ${id} --repo ${repo}`);
}
console.log(`ok: ${version} is on npm; next: npx holdspace@${version}`);
