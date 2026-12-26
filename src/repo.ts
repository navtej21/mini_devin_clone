import { mkdirSync } from "node:fs";
import { join } from "node:path";

export async function git(cwd: string, args: string[]) {
  const p = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
  ]);
  const exitCode = await p.exited;
  return { stdout, stderr, exitCode };
}

export async function cloneRepo(url: string, parentDir: string): Promise<string> {
  // Only plain https URLs: stops things like "--upload-pack=..." sneaking in as an argument
  if (!/^https:\/\/\S+$/.test(url)) throw new Error("repo url must start with https://");
  mkdirSync(parentDir, { recursive: true });
  const dir = join(parentDir, `run-${Date.now()}`);
  const r = await git(parentDir, ["clone", "--", url, dir]);
  if (r.exitCode !== 0) throw new Error(`clone failed: ${r.stderr.trim()}`);
  return dir;
}