# Releasing

Pushing a `v<version>` tag runs `.github/workflows/main.yml`, which packages the extension and publishes it to GitHub and the VS Code Marketplace. Before it packages anything, it stops if the tag does not match `version` in `package.json`, or if `CHANGELOG.md` has no `## [<version>]` heading. It packs the newest Published datasets, `datasets-v3.json`: it stops if their download fails or is not whole, valid JSON of the shape this version reads, with a build number, or if they do not fit the Dataset shape, `datasets-v3.shape.json` ([CONTRIBUTING.md](../CONTRIBUTING.md#check-before-you-push) says what to run). It also stops if they change a tracked file when packaging runs `pnpm run scripts` (`package.json`, `generated/enumList/`): run `pnpm run scripts`, commit, push, then move the tag to that commit: `git tag -f v<version>`, then `git push -f origin v<version>`.

Steps, in order:

1. In `package.json`, set `version` to the release version (for example `1.7.9-dev` becomes `1.7.9`).
2. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [<version>]`, exactly that, with no date. Above it, open a new empty `## [Unreleased]`.
3. Commit, for example `release: 1.7.9`.
4. Tag that commit `v<version>`, for example `git tag v1.7.9`.
5. Push the commit, then the tag: `git push`, then `git push origin v<version>`.
