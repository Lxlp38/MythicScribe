# Contributing

## Set up

You need the Node version in [.nvmrc](.nvmrc) and [pnpm](https://pnpm.io).

```
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install --frozen-lockfile
```

Without the variable, the install also downloads Chromium, which only `pnpm run openweb` and the web tests need. To get it later, run `pnpm rebuild @playwright/browser-chromium` without the variable.

The extension loads its built-in Datasets from `datasets-v3.json` at the root of the checkout, which git ignores. Get it once with `pnpm run data`, which always downloads the newest one; `pnpm run scripts` downloads it only when it is missing.

To try Datasets that you made yourself, run MythicChecker's `pixi run start` next to this checkout: it writes over the file, with build number 0. A development window loads them when `MythicScribe.datasetSource` is `Local` there. `pnpm run data` brings back the published one.

## Run the extension

Open the repo in VS Code and press F5, or pick a configuration in the Run and Debug view ([.vscode/launch.json](.vscode/launch.json)):

- **Run Extension (Desktop)** opens a window with the extension loaded.
- **Run Extension (Web)** does the same for the web build.
- **Run Extension Tests** runs the tests inside the debugger.

Each one first runs the default build task, `pnpm run build`. To rebuild whenever a TypeScript file under `src/` is saved, run `pnpm run w`. To try the web build in a browser, run `pnpm run openweb`: it needs Chromium (see [Set up](#set-up)).

## Test

The tests under `test/core/` check the core, the code that imports nothing of VS Code ([ADR 0001](docs/adr/0001-the-core-does-not-depend-on-vs-code.md)). They run in plain Node, with no build and no VS Code:

```
pnpm run test:core
```

They also check the highlighting grammar, `syntaxes/mythicscript.tmLanguage.json`, with the TextMate engine that VS Code uses (`vscode-textmate`), in `test/core/suite/grammar.test.ts`.

The tests under `test/node/` run in VS Code:

```
pnpm test
```

This builds, then downloads about 1 GB of VS Code into `.vscode-test/` the first time. To share one copy between several checkouts, set `VSCODE_TEST_CACHE` to a shared folder. VS Code prints many unrelated errors during the run: search the output for `passing|failing`.

To time the extension's start and each step of its scan on a folder of config files, in that VS Code, run `pnpm run bench:scan -- <folder> [--runs N]` ([scripts/bench/scan.ts](scripts/bench/scan.ts)).

The tests under `test/web/` run the web build in VS Code for the Web, in a headless Chromium (see [Set up](#set-up)):

```
pnpm run test:web
```

This builds, then downloads VS Code for the Web into `.vscode-test-web/` the first time; with `VSCODE_TEST_CACHE` set, into its `web/` folder. The server always uses port 3000, so run one at a time.

## Check before you push

The list of checks is the steps of the `checks` job in [.github/workflows/ci.yml](.github/workflows/ci.yml) up to `Upload the coverage report`; the steps after it build the dev build ([docs/releasing.md](docs/releasing.md)). Each command of a check also runs locally.

CI also runs on `master` once a day, and on demand from the Actions tab, because each run tests the newest `datasets-v3.json`: a new build can break `master` with no push to show it. GitHub mails a failed scheduled run to whoever last changed the `cron` line, and turns the schedule off after 60 days with no activity in the repo. When that happens, turn it back on from the workflow's page in the Actions tab.

If you change the setting definitions, or newer data changes the lists in them, run `pnpm run scripts` to regenerate the contributions in `package.json` and `generated/enumList/`. CI runs on the newest `datasets-v3.json`, and fails if they are out of date.

The Dataset types in `src/core/datasets/types/` are generated from `datasets-v3.shape.json`, the Dataset shape, which MythicChecker writes at the root of this checkout. CI fails if the types are out of date. `pnpm run scripts` also checks `datasets-v3.json` against the shape, and fails when it does not fit, naming the first places that do not: MythicChecker has changed the shape and this repo has not taken it yet. When MythicChecker changes the shape, run `pixi run shape` there, then `pnpm run scripts` here, and commit both files. `pnpm run scripts` checks the data before it generates the types, so if your `datasets-v3.json` is older than the new shape, first run `pnpm run data` for the newest one, or MythicChecker's `pixi run start` for data you made yourself.

The schemas for those who write Custom datasets by hand, `custom-datasets-v3.schema.json` and `custom-datasets-bundle.schema.json`, are written by hand beside the shape; `package.json` contributes them through `jsonValidation`, for the file endings that the commands save (`CUSTOM_DATASET_ENDING` and `BUNDLE_ENDING` in `src/core/packageData.ts`, which a test holds equal), and the first takes every Dataset rule from the shape by `$ref`. `pnpm run scripts` checks the samples in `test/fixtures/datasets/`: each in `good/` must fit the schema of its file ending, and each in `bad/` must not. A new shape number gets a new Custom dataset schema, written by hand.

Follow [CODING_STANDARDS.md](CODING_STANDARDS.md), which also says when a change needs a line in `CHANGELOG.md`.

## Release

Maintainers only: see [docs/releasing.md](docs/releasing.md).
