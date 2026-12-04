## Agent skills

### Issue tracker

Issues and specs are local Markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels, written on each issue's `Status:` line. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## CI

`.github/workflows/ci.yml` runs on every pull request and every push to `master`. Its steps are the list of checks, and each step's command also runs locally (without `xvfb-run -a` off Linux).

## Releasing

The release steps, and what the release workflow checks, are in `docs/releasing.md`.
