
import { resolve } from "node:path";
import { startContainer, removeContainer, execInContainer } from "../src/sandbox";
import { runAgent } from "../src/agent";
import { cloneRepo, git } from "../src/repo";
import { parseRepo, pushBranch, openPR } from "../src/github";

const [repoUrl, task] = process.argv.slice(2);
if (!repoUrl || !task) {
  console.error('usage: bun run scripts/run.ts <repo-url> "<task>"');
  process.exit(1);
}

const token = process.env.GITHUB_TOKEN ?? process.env.GITHUB_API_KEY;
if (!token) throw new Error("set GITHUB_TOKEN in .env");

const dir = await cloneRepo(repoUrl, resolve("devin-workspace"));
console.log(`cloned into ${dir}`);

const name = `devin-${Date.now()}`;
await startContainer(name, dir);
try {
  const summary = await runAgent(name, task);
  console.log("\n--- agent summary ---\n" + summary);

  const status = await git(dir, ["status", "--short"]);
  console.log("\n--- git status ---\n" + (status.stdout || "(no changes)"));

  const diff = await git(dir, ["diff"]);
  console.log("--- git diff ---\n" + (diff.stdout || "(no changes to tracked files)"));

  const tests = await execInContainer(name, "bun test", 60);
  console.log("--- bun test (run by us, not the agent) ---\n" + tests);

  const changed = status.stdout.trim() !== "";
  const testsPassed = tests.startsWith("exit code: 0");

  if (!changed) {
    console.log("\nNo changes, so no PR.");
  } else if (!testsPassed) {
    console.log("\nTests failed, so no PR.");
  } else {
    const { owner, repo } = parseRepo(repoUrl);
    const base = (await git(dir, ["rev-parse", "--abbrev-ref", "HEAD"])).stdout.trim();
    const branch = `devin/${Date.now()}`;

    for (const args of [
      ["checkout", "-b", branch],
      ["add", "-A"],
      ["-c", "user.name=Mini Devin", "-c", "user.email=mini-devin@users.noreply.github.com",
       "commit", "-m", `mini-devin: ${task.slice(0, 60)}`],
    ]) {
      const r = await git(dir, args);
      if (r.exitCode !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim()}`);
    }

    await pushBranch(dir, branch, token);
    const url = await openPR({
      owner, repo, token, head: branch, base,
      title: `mini-devin: ${task.slice(0, 60)}`,
      body: `${summary}\n\nTests run by the harness after the agent finished:\n\n\`\`\`\n${tests}\n\`\`\``,
    });
    console.log(`\nPR opened: ${url}`);
  }
} finally {
  await removeContainer(name);
}
