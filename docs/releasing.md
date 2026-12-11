# Releasing

Pushing a `v<version>` tag runs `.github/workflows/main.yml`, which packages the extension and publishes it to GitHub and the VS Code Marketplace. Before it packages anything, it stops if the tag does not match `version` in `package.json`, or if `CHANGELOG.md` has no `## [<version>]` heading. It packs the newest Published datasets, `datasets-v3.json`: it stops if their download fails or is not whole, valid JSON of the shape this version reads, with a build number, or if they do not fit the Dataset shape, `datasets-v3.shape.json` ([CONTRIBUTING.md](../CONTRIBUTING.md#check-before-you-push) says what to run). It also stops if they change a tracked file when packaging runs `pnpm run scripts` (`package.json`, `generated/enumList/`): run `pnpm run scripts`, commit, push, then move the tag to that commit: `git tag -f v<version>`, then `git push -f origin v<version>`.

Steps, in order:

1. In `package.json`, set `version` to the release version (for example `1.7.9-dev` becomes `1.7.9`).
2. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [<version>]`, exactly that, with no date. Above it, open a new empty `## [Unreleased]`.
3. Commit, for example `release: 1.7.9`.
4. Tag that commit `v<version>`, for example `git tag v1.7.9`.
5. Push the commit, then the tag: `git push`, then `git push origin v<version>`.

## Dev builds

`.github/workflows/ci.yml` publishes the dev builds. On a pull request and on a push to `master`, its `checks` job packages the extension with the commit number, `git rev-list --count HEAD`, in the version of the .vsix, and uploads it as an artifact named `mythicscribe-<version>`. `package.json` keeps its version, and nothing is committed or tagged: `vsce package` takes the version with `--no-update-package-json`. `scripts/devVersion.ts` makes the version: `<version>.<commit number>` when `version` in `package.json` has a prerelease part (`1.7.9-dev` gives `1.7.9-dev.701`), `<version>-dev.<commit number>` when it has none (`1.7.9` gives `1.7.9-dev.701`). A pull request build adds `.pr<number>` (`1.7.9-dev.701.pr57`), because its merge commit can have the commit number of a later build of `master`. The daily run and the release run package as a check only: they stamp and upload nothing.

On a push to `master` whose checks pass, the `dev-release` job moves the `dev` tag to the commit through the GitHub REST API, and replaces `mythicscribe-dev.vsix` on the "Dev Build" prerelease, whose notes give the version and the commit number. It publishes nothing when `dev` already points at a newer commit, as builds of quick pushes can finish in either order, and it stops when it cannot read an existing `dev` tag. One `dev-release` job runs at a time, and a pending one gives way to the next push's, so after quick pushes `dev` can stay one commit behind until the next push. A pull request publishes nothing: its .vsix is only the artifact of its run.
