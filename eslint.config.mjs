import typescriptEslint from '@typescript-eslint/eslint-plugin';
// eslint-disable-next-line import/no-unresolved
import tsParser from '@typescript-eslint/parser';
import eslintPluginImport from 'eslint-plugin-import';
import eslintPluginPromise from 'eslint-plugin-promise';
import eslintPluginPrettier from 'eslint-plugin-prettier';
import eslintPluginRegexp from 'eslint-plugin-regexp';

const LINE_RULE_MESSAGE =
    'Comments (`#`) and row breaks are found in src/common/textPlaces.ts: ask it, or move the rule there.';

export default [
    {
        files: ['src/**/*.ts'],
    },

    {
        settings: {
            'import/resolver': {
                node: {
                    extensions: ['.js', '.ts', '.d.ts'],
                    moduleDirectory: ['node_modules', './'],
                },
            },
        },

        plugins: {
            '@typescript-eslint': typescriptEslint,
            import: eslintPluginImport,
            promise: eslintPluginPromise,
            prettier: eslintPluginPrettier,
            regexp: eslintPluginRegexp,
        },

        languageOptions: {
            parser: tsParser,
            ecmaVersion: 2022,
            sourceType: 'module',
        },

        rules: {
            // Prettier Integration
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
            curly: ['warn', 'all'], // Always use braces for clarity
            eqeqeq: ['warn', 'always'], // Enforce strict equality checks
            'no-throw-literal': 'warn', // Prevent throwing literals as exceptions
            semi: ['warn', 'always'], // Enforce semicolons
            'no-console': 'warn', // Discourage console usage
            'no-debugger': 'warn', // Discourage debugger usage

            // Import Rules
            'import/order': [
                'warn',
                {
                    groups: ['builtin', 'external', 'internal', ['parent', 'sibling', 'index']],
                    'newlines-between': 'always',
                },
            ],
            'import/no-unresolved': [
                'error',
                {
                    ignore: ['^vscode$', '^@node/', '^@webview/', '^@common/'],
                },
            ],
            'import/no-duplicates': 'warn',

            // Promise Rules
            'promise/always-return': 'warn',
            'promise/no-return-wrap': 'error',
            'promise/param-names': 'error',
            'promise/no-nesting': 'warn',

            // Regexes that backtrack super-linearly: the class Sonar reports as S8786
            'regexp/no-super-linear-backtracking': 'error',
            'regexp/no-super-linear-move': 'error',

            // Code Consistency and Readability
            'no-trailing-spaces': 'warn', // Remove unnecessary trailing spaces
            'object-curly-spacing': ['warn', 'always'], // Enforce spacing inside braces
            'array-bracket-spacing': ['warn', 'never'], // Enforce no spaces inside array brackets
            'arrow-spacing': ['warn', { before: true, after: true }], // Enforce spacing around arrow function arrows
        },
    },
    // Where comments and rows are is answered in one module. A regex that finds a `#` or a line
    // break elsewhere writes that rule again. A `#` in a negated class, as in `[^#:\s]+`, only
    // keeps it out of a word, so it does not count.
    {
        files: ['src/**/*.ts', 'src/**/*.js'],
        ignores: ['src/common/textPlaces.ts'],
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
];
