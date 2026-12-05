import { defineConfig } from '@vscode/test-cli';

// Used by VS Code's Testing view (the Extension Test Runner extension).
// It runs the built tests, so build first: `pnpm run compile`.
export default defineConfig({
    files: 'dist/node/test/suite/**/*.test.js',
    mocha: {
        ui: 'tdd',
        timeout: 10000,
        preload: './dist/node/test/index.js',
    },
});
