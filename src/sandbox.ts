import { docker } from "./docker";

const MAX_RESULT_CHARS = 8000;

export async function startContainer(name: string, hostDir: string) {
  const r = await docker([
    "run", "-d", "--init",
    "--name", name,
    "--label", "devin=1",
    "--network", "none",
    "--user", "1000:1000",
    "--memory", "512m", "--memory-swap", "512m",
    "--cpus", "1",
    "--pids-limit", "128",
    "-v", `${hostDir}:/work`,
    "-w", "/work",
    "oven/bun:1-alpine",
    "sleep", "3600",
  ]);
  if (r.exitCode !== 0) throw new Error(`start failed: ${r.stderr.trim()}`);
}

export async function removeContainer(name: string) {
  await docker(["rm", "-f", name]);
}

export async function execInContainer(
  name: string,
  command: string,
  timeoutSec = 30,
): Promise<string> {
  const r = await docker([
    "exec", name,
    "timeout", "-s", "KILL", String(timeoutSec),
    "sh", "-c", command,
  ]);

  let text =
    `exit code: ${r.exitCode}\n` +
    `stdout:\n${r.stdout}\n` +
    `stderr:\n${r.stderr}`;

  if (r.truncated) text += "\n[output was cut off at the size limit]";
  if (text.length > MAX_RESULT_CHARS) {
    text = text.slice(0, MAX_RESULT_CHARS) + "\n[truncated]";
  }
  return text;
}