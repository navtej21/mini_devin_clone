# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Mini Devin: a small Bun/TypeScript coding agent. Given a GitHub https repo URL and a plain-English task, it clones the repo, lets Claude work on it via a single `bash` tool inside a locked-down Docker container, verifies the result itself, and opens a PR. See `README.md` for the safety-control table and known limits.

## Commands

- Install: `bun install` (also `docker pull oven/bun:1-alpine`; Docker, git and Bun must be available)
- Run the agent: `bun run scripts/run.ts <https-repo-url> "<task>"`
- Typecheck: `bun run typecheck` (`bun check`)
- Check env keys are loaded: `bun run src/check.ts` (prints key lengths only)
- There is no test suite in this repo. `bun test` runs only inside the *target* repo's container, from `scripts/run.ts`.
- `scripts/try.ts` is a manual sandbox smoke test with a hardcoded workspace path; edit it before use.

## Architecture

Control flow lives in `scripts/run.ts`; everything else is a small module it composes:

1. `src/repo.ts` – host-side `git()` helper (argument arrays, never shell strings) and `cloneRepo`, which only accepts `https://` URLs and clones into `devin-workspace/run-<timestamp>/`.
2. `src/sandbox.ts` + `src/docker.ts` – start a container (no network, non-root, memory/CPU/pid limits) with the cloned dir mounted at `/work`; `execInContainer` runs commands under an in-container `timeout`; `docker()` wraps `Bun.spawn` with output capping.
3. `src/agent.ts` – the Anthropic SDK tool-use loop (model `claude-sonnet-5-5`, one `bash` tool, max 20 steps). Tool errors are returned to the model as `is_error` results rather than thrown.
4. `scripts/run.ts` then verifies on the host: `git status`/`git diff`, and re-runs `bun test` in the container itself (checks the output string starts with `exit code: 0`). A PR is only opened if there are changes **and** tests pass.
5. `src/github.ts` – `pushBranch` passes the token via a one-off `http.extraheader` so it is never written to `.git/config`; `openPR` calls the GitHub REST API. Git push/PR happen on the host; the token must never enter the container.

## Gotchas

- Env var names are inconsistent: `src/agent.ts` reads `CLAUDE_API_KEY` (not `ANTHROPIC_API_KEY` as the README says), and `scripts/run.ts` accepts `GITHUB_TOKEN` or `GITHUB_API_KEY`. Keys live in the gitignored `.env`, which Bun loads automatically.
- `readCapped` in `src/docker.ts` compares against `MAX_RESULT_CHARS` (8000) rather than its `max` argument and never sets `truncated` to true; fix before relying on the 1 MB cap or the truncation flag.
- `devin-workspace/` holds cloned target repos from past runs and is working data, not source.
- The container image is Bun-only with no git and no network, so agent tasks can't install dependencies.
