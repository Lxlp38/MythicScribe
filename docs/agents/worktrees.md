# Working in a git worktree

A worktree starts with no `node_modules/`, no downloaded VS Code, no `datasets-v3.json` and no `.scratch/`. Set it up like this:

1. Install as [CONTRIBUTING.md](../../CONTRIBUTING.md#set-up) says. Without `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD`, the install also waits on any other Playwright install running on the machine.
2. Run the tests (see [CONTRIBUTING.md](../../CONTRIBUTING.md#test)) with `VSCODE_TEST_CACHE` set to the main checkout's `.vscode-test/`, so the worktree does not download its own copy of VS Code. `test/node/runTests.ts` and `test/web/runTests.ts` read the variable. Send the output to a log file and search it for `passing|failing`.
3. Copy `datasets-v3.json` from the main checkout: git ignores it, so the worktree has none (see [CONTRIBUTING.md](../../CONTRIBUTING.md#set-up)). When the main checkout has none (it is on `master` before this branch lands), run `pnpm run data` in the worktree to get it.
4. Read and edit tickets in the main checkout: `.scratch/` is gitignored, so the worktree has none (see [issue-tracker.md](issue-tracker.md)).
