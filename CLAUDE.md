## Agent skills

### Issue tracker

Issues and specs are local Markdown files under `.scratch/`. How a ticket closes, and how a branch lands on `master`: see `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels, written on each issue's `Status:` line. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Architecture

Before adding a rule about rows, comments, keys, Schemas, file types, mechanic lines, Links or Nodes, find its home module in `docs/architecture.md`.

## Worktrees

Setting up a git worktree (install, VS Code test cache, tickets): see `docs/agents/worktrees.md`.

## CI

`.github/workflows/ci.yml` runs on every pull request, every push to `master`, once a day on `master` and on demand. The steps of its `checks` job up to `Upload the coverage report` are the list of checks, and each of their commands also runs locally (without `xvfb-run -a` off Linux); the steps after it stamp and upload a dev build (`docs/releasing.md`). Its `dev-release` and `sonar` jobs run only in CI. Its `workflows` job lints `.github/` with actionlint and zizmor: before pushing a workflow change, run both with `pnpm run lint:workflows` (needs Docker).

## Releasing

The release steps, and what the release workflow checks, are in `docs/releasing.md`.
