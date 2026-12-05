/* eslint-disable no-console */
import * as path from 'path';

import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron';

import { withCacheLock } from './cacheLock';

async function main() {
    console.log('Running tests...');
    try {
        // The folder containing the extension's package.json
        const extensionDevelopmentPath = path.resolve(__dirname, '../../../');

        // The path to the test runner script
        const extensionTestsPath = path.resolve(__dirname, './index');
        console.log(extensionDevelopmentPath, extensionTestsPath);
        // Shares one downloaded VS Code between checkouts; unset, each checkout downloads its own into .vscode-test/.
        const cachePath = process.env.VSCODE_TEST_CACHE;
        const vscodeExecutablePath = cachePath
            ? await withCacheLock(cachePath, () =>
                  downloadAndUnzipVSCode({ cachePath, extensionDevelopmentPath })
              )
            : undefined;

        // Run the tests
        await runTests({
            extensionDevelopmentPath,
            extensionTestsPath,
            vscodeExecutablePath,
        });
    } catch (err) {
        console.error('Failed to run tests:', err);
        process.exit(1);
    }
}

void main();
