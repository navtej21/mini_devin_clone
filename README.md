# Mini Devin

A small coding agent. You give it a GitHub repo URL and a task in plain English. It works on a copy of the repo inside a locked-down Docker container, checks its own result, and opens a pull request.

```
bun run scripts/run.ts https://github.com/<you>/<repo>.git "Add a subtract(a, b) function to math.ts and a test for it. Run the tests to verify."
```

Example PR it opened: `<paste your PR link here>`

## How it works

1. **Clone (host).** The repo is cloned into a fresh folder under `devin-workspace/`. Only plain `https://` URLs are accepted.
2. **Start a sandbox.** A Docker container starts with that folder mounted at `/work`. It has no network.
3. **Agent loop.** The model (Claude, through the Anthropic SDK) gets the task and one tool, `bash`. Each round: the model asks for a command, the command runs in the container, and the result (exit code, stdout, stderr) goes back to the model. The loop ends when the model answers in plain text, or after 20 steps.
4. **Verify (host).** After the agent stops, the harness prints `git status` and `git diff`, and runs the tests itself. It does not rely on the agent's summary.
5. **Open a PR (host).** Only if there are changes and the tests pass, the harness creates a branch, commits, pushes, and opens a pull request through the GitHub API. The PR body contains the agent's summary and the test output.
6. **Clean up.** The container is always removed, even if something fails.

## Requirements

- [Bun](https://bun.sh)
- Docker (tested with Docker Desktop on Windows)
- Git
- An Anthropic API key
- A GitHub fine-grained token for the target repo, with **Contents: Read and write** and **Pull requests: Read and write**

## Setup

```
bun install
docker pull oven/bun:1-alpine
```

Create a `.env` file in the project root (it is gitignored):

```
ANTHROPIC_API_KEY=...
GITHUB_TOKEN=...
```

Never commit this file or paste these keys anywhere.

## Run

```
bun run scripts/run.ts <repo-url> "<task>"
```

You will see each command the agent runs (`[step N] $ ...`), then the agent's summary, then the harness's own `git status`, `git diff`, and test run, and finally the PR link.

## Safety design

The model chooses the commands, so the container is the security boundary.

| Control | What it prevents |
|---|---|
| `--network none` | Downloading code, or sending anything out |
| `--user 1000:1000` | Running as root inside the container |
| `--memory 512m` and equal `--memory-swap` | One command using all the memory |
| `--cpus 1`, `--pids-limit 128` | CPU hogging and fork bombs |
| `--init` | Zombie processes piling up |
| `timeout -s KILL 30` inside the container | A command that hangs forever |
| 1 MB output cap, 8000-character result cap | Memory blow-up, and flooding the model's context |
| Step limit of 20 | A runaway agent loop |
| Container removed in `finally` | Containers left behind after a failure |

Other decisions:

- **The token never enters the container.** Cloning, committing, pushing, and the PR all happen on the host. The push passes the token for that one command only, so it is not written to `.git/config`, where the agent could read it.
- **Git commands are passed as argument arrays,** never joined into a shell string, and the clone URL is checked and placed after `--`.
- **Independent verification.** The harness runs the tests itself after the agent stops, and prints `git status` as well as `git diff` (new files do not appear in a diff).
- **No PR without evidence.** No changes, or failing tests, means no PR.
- **Tool errors go back to the model** as results, so it can recover from a failed command.

## Project layout

```
src/docker.ts     runs docker commands, with an output cap
src/sandbox.ts    start, exec in, and remove the container
src/agent.ts      the agent loop, the bash tool, the system prompt
src/repo.ts       host-side git helpers and the safe clone
src/github.ts     push with a token, and open the PR
scripts/run.ts    the entry point
```

## Limits

- **No network in the container**, so it cannot run `npm install` or `pip install`. It works on small repos whose dependencies are not needed, or are already in the repo. Real projects would need an install step on the host before the agent starts.
- **One tool.** With only `bash`, the agent edits files with shell commands. On large repos it would be slow and clumsy.
- **Tested lightly.** It has been run on one small task (adding a function and a test to a tiny TypeScript repo). There is no evaluation set yet, so no success rate to report.
- **The container image is Bun only** (`oven/bun:1-alpine`), with no git inside. Other languages need another image.
- **GitHub only,** and one task per run.
- **The agent can still be wrong.** The harness checks that tests pass, not that the change is the right one. A human should review the PR.

## What I would do next

- A small evaluation set of tasks with automatic checks, to measure a success rate.
- File tools (read, write, edit, search) so the agent does not rely on shell commands for editing.
- Context management for long runs: token counting and summarising old turns.
- An install step on the host, so projects with dependencies can run offline in the container.
- A saved log of every step for each run.