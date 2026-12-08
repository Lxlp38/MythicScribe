/* eslint-disable no-console */
import * as path from 'path';

import { runTests } from '@vscode/test-web';

import { withCacheLock } from '../node/cacheLock';

/** Runs the web tests in VS Code for the Web, in a headless Chromium. */
async function main() {
    try {
        // The folder containing the extension's package.json
        const extensionDevelopmentPath = path.resolve(__dirname, '../../');
        // Shares one downloaded VS Code between checkouts, next to the desktop one; unset, each
        // checkout downloads its own into .vscode-test-web/.
        const cachePath =
            process.env.VSCODE_TEST_CACHE && path.join(process.env.VSCODE_TEST_CACHE, 'web');
        const run = () =>
            runTests({
                browserType: 'chromium',
                headless: true,
                // Stable changes once a month; Insiders, the default, every day.
                quality: 'stable',
                extensionDevelopmentPath,
                extensionTestsPath: path.resolve(
                    extensionDevelopmentPath,
                    'dist/web/test/index.js'
                ),
                // The workspace: a virtual file system, whose changes stay in memory.
                folderPath: path.resolve(extensionDevelopmentPath, 'test/fixtures'),
                // @vscode/test-web deletes this whole folder before it downloads a new VS Code.
                testRunnerDataDir: cachePath && path.join(cachePath, 'vscode'),
            });
        // The lock covers the whole run: the download, and the server, whose port is always 3000.
        await (cachePath ? withCacheLock(cachePath, run) : run());
    } catch (err) {
        console.error('Failed to run the web tests:', err);
        process.exit(1);
    }
}

void main();
