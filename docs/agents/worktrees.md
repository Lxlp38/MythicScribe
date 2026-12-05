# Working in a git worktree

A worktree starts with no `node_modules/`, no downloaded VS Code and no `.scratch/`. Set it up like this:

1. Install with `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install --frozen-lockfile`. Without the variable, the install downloads Chromium for `pnpm run openweb`, and it waits on any other Playwright install running on the machine.
2. Run the tests with `VSCODE_TEST_CACHE` set to a folder every checkout shares, such as the main checkout's `.vscode-test/`. Without it, `pnpm test` downloads its own copy of VS Code (about 1 GB) into the worktree. `test/node/runTests.ts` reads the variable. VS Code prints many unrelated errors during the run, so send the output to a log file and search it for `passing|failing`.
3. Read and edit tickets in the main checkout: `.scratch/` is gitignored, so the worktree has none (see [issue-tracker.md](issue-tracker.md)).
