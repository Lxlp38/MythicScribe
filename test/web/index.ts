/* eslint-disable no-console */
import './mochaSetup';
// One bundle holds every test file: the web worker that runs the tests loads only this one.
import './suite/bundledcopy.test';
import './suite/downloads.test';
import './suite/authorschemas.test';

/** Called by VS Code for the Web, which @vscode/test-web runs (test/web/runTests.ts). */
export function run(): Promise<void> {
    return new Promise((resolve, reject) => {
        try {
            mocha.run((failures) => {
                if (failures > 0) {
                    reject(new Error(`${failures} tests failed.`));
                } else {
                    resolve();
                }
            });
        } catch (err) {
            console.error(err);
            reject(err);
        }
    });
}
