import { builtinModules } from 'node:module';

import typescriptEslint from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import { createNodeResolver, importX } from 'eslint-plugin-import-x';
import eslintPluginPromise from 'eslint-plugin-promise';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';
import eslintPluginRegexp from 'eslint-plugin-regexp';

const LINE_RULE_MESSAGE =
    'Comments (`#`) and row breaks are found in src/core/textPlaces.ts: ask it, or move the rule there.';

const CORE_RULE_MESSAGE =
    'The core imports nothing of VS Code, of the extension or of the Node built-ins: docs/adr/0001-the-core-does-not-depend-on-vs-code.md.';

export default [
    {
        files: ['src/**/*.ts', 'test/**/*.ts', 'scripts/**/*.ts'],
    },

    // Runs Prettier as a rule and turns off the core rules that would disagree with it
    // (eslint-config-prettier). The blocks below may turn some back on, as `curly` is.
    eslintPluginPrettierRecommended,

    {
        settings: {
            'import-x/resolver-next': [createNodeResolver({ extensions: ['.js', '.ts', '.d.ts'] })],
        },

        plugins: {
            '@typescript-eslint': typescriptEslint,
            'import-x': importX,
            promise: eslintPluginPromise,
            regexp: eslintPluginRegexp,
        },

        languageOptions: {
            parser: tsParser,
            ecmaVersion: 2022,
            sourceType: 'module',
        },

        rules: {
            // Prettier Integration: warn, as the other style rules do; --max-warnings 0 fails on it
            'prettier/prettier': 'warn',

            // TypeScript-Specific Rules
            '@typescript-eslint/no-unused-vars': [
                'warn',
                { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
            ],
            '@typescript-eslint/explicit-function-return-type': 'off',
            '@typescript-eslint/no-explicit-any': 'warn',
            '@typescript-eslint/naming-convention': [
                'warn',
                {
                    selector: 'import',
                    format: ['camelCase', 'PascalCase'],
                },
            ],
            '@typescript-eslint/no-var-requires': 'error',

            // General Best Practices
            // Always use braces for clarity. eslint-config-prettier turns it off, and documents
            // 'all' as safe to turn back on: Prettier never removes braces.
            curly: ['warn', 'all'],
            eqeqeq: ['warn', 'always'], // Enforce strict equality checks
            'no-throw-literal': 'warn', // Prevent throwing literals as exceptions
            'no-console': 'warn', // Discourage console usage
            'no-debugger': 'warn', // Discourage debugger usage
            // An invisible character (a BOM, a no-break space) in the code, a string, a template
            // or a regex: write it as an escape, so a reader sees it.
            'no-irregular-whitespace': [
                'error',
                { skipStrings: false, skipTemplates: false, skipRegExps: false },
            ],

            // Import Rules
            'import-x/order': [
                'warn',
                {
                    groups: ['builtin', 'external', 'internal', ['parent', 'sibling', 'index']],
                    'newlines-between': 'always',
                },
            ],
            'import-x/no-unresolved': [
                'error',
                {
                    ignore: ['^vscode$', '^@node/', '^@webview/', '^@common/', '^@core/'],
                },
            ],
            'import-x/no-duplicates': 'warn',

            // Promise Rules
            'promise/always-return': 'warn',
            'promise/no-return-wrap': 'error',
            'promise/param-names': 'error',
            'promise/no-nesting': 'warn',

            // Regexes that backtrack super-linearly: the class Sonar reports as S8786
            'regexp/no-super-linear-backtracking': 'error',
            'regexp/no-super-linear-move': 'error',
        },
    },
    // Rules that need the type checker. Only the TypeScript files are in tsconfig.json, so they
    // stay off the JavaScript ones (src/webviews/nodegraph.js).
    {
        files: ['**/*.ts'],
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            // A promise nobody awaits or catches: its rejection goes unhandled, and the caller
            // carries on before it settles.
            '@typescript-eslint/no-floating-promises': 'error',
            // An async function where a void callback is expected: same, inside forEach and APIs.
            '@typescript-eslint/no-misused-promises': 'error',
        },
    },
    // The scripts run from the command line, where the console is their output.
    {
        files: ['scripts/**/*.ts'],
        rules: {
            'no-console': 'off',
        },
    },
    // Where comments and rows are is answered in one module. A regex that finds a `#` or a line
    // break elsewhere writes that rule again. A `#` in a negated class, as in `[^#:\s]+`, only
    // keeps it out of a word, so it does not count.
    {
        files: ['src/**/*.ts', 'src/**/*.js'],
        ignores: ['src/core/textPlaces.ts'],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    // A regex literal whose pattern has `#`, `\n` or `\r`.
                    selector: String.raw`Literal[regex.pattern=/(?<!\[\^[^\]]*)#|\\[nr]/]`,
                    message: LINE_RULE_MESSAGE,
                },
                {
                    // `new RegExp('...')`: the string holds a `#`, a line break, or `\n` or `\r`.
                    selector: String.raw`NewExpression[callee.name='RegExp'] > Literal.arguments[value=/(?<!\[\^[^\]]*)#|\n|\r|\\[nr]/]`,
                    message: LINE_RULE_MESSAGE,
                },
            ],
        },
    },
    // The core does not depend on VS Code: it imports nothing of `vscode`, of the Node built-ins
    // or of the rest of `src/`, where the extension is. An import through an alias is matched by
    // its name, a relative one by the file it resolves to.
    {
        files: ['src/core/**/*.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: ['vscode', ...builtinModules].map((name) => ({
                        name,
                        message: CORE_RULE_MESSAGE,
                    })),
                    patterns: [
                        {
                            regex: String.raw`^node:|^@(common|node|web|webviews)/`,
                            message: CORE_RULE_MESSAGE,
                        },
                    ],
                },
            ],
            'import-x/no-restricted-paths': [
                'error',
                {
                    zones: [
                        {
                            target: './src/core',
                            from: './src',
                            except: ['./core'],
                            message: CORE_RULE_MESSAGE,
                        },
                    ],
                },
            ],
        },
    },
];
