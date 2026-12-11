import { defineConfig } from '@vscode/test-cli';

// Used by VS Code's Testing view (the Extension Test Runner extension).
// It runs the built tests, so build first: `pnpm run compile`.
export default defineConfig({
    files: 'dist/node/test/suite/**/*.test.js',
    mocha: {
        ui: 'tdd',
        // As in test/node/index.ts.
        timeout: 60000,
        preload: './dist/node/test/index.js',
    },
});
