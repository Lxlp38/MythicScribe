import * as assert from 'assert';

import * as vscode from 'vscode';
import { URI } from 'vscode-uri';

import { splitCursor } from '../cursorMarker';
import { Schema, SchemaElementSpecialKeys } from '../../../src/common/objectInfos';
import { convertSchema } from '../../../src/common/datasets/schemaConversion';
import { SchemaDataset, SchemaOption } from '../../../src/common/datasets/types/Schema';
import {
    findElement,
    findKeys,
    findOptions,
    SearchOptions,
} from '../../../src/common/schemas/schemaElement';
import { extensionSettings } from '../../../src/common/providers/configProvider';
import { setSettings } from '../../../src/common/settings';

// The search runs on plain text: no document, no editor.
suite('The Schema element of a place', () => {
    const OFF = 'SchemaElementTestPluginOff';
    const option = (description: string, more: Partial<SchemaOption> = {}): SchemaOption =>
        ({ type: 'string', description, ...more }) as SchemaOption;
    const data: SchemaDataset = {
        BossBar: option('The bar', { type: 'section', keys: { Title: option('The title') } }),
        Bonuses: option('The bonuses', {
            type: 'sections',
            keys: {
                Pieces: option('The pieces', { type: 'integer' }),
                Stats: option('The stats', { type: 'list', of: 'stat' }),
            },
        }),
        Trades: option('The trades', {
            type: 'section',
            keys: {
                '<name>': option('A trade', {
                    type: 'section',
                    keys: { MaxUses: option('The uses', { type: 'integer' }) },
                }),
            },
        }),
        Attributes: option('The attributes', {
            type: 'section',
            keys: { '<name>': option('An attribute', { names: 'attributes' }) },
        }),
        Variables: option('The variables', {
            type: 'section',
            extends: 'mobvariables',
            maxDepth: true,
            keys: {},
        }),
        Drops: option('The drops', { type: 'map' }),
        Extra: option('Of a plugin that is off', {
            type: 'section',
            plugin: OFF,
            keys: { Inner: option('Inside it') },
        }),
        Pets: option('The pets', {
            type: 'section',
            keys: { Hidden: option('Off', { plugin: OFF }), Shown: option('On') },
        }),
    };
    const attributes = new Map([
        ['DAMAGE', { description: 'The damage' }],
        ['ARMOR', { description: 'The armor' }],
    ]);
    const schema: Schema = convertSchema('test', data, {
        getSchema: () => ({}),
        getEnum: () => attributes,
        getMobVariables: (context) =>
            context?.node === 'boss'
                ? ({
                      rage: { type: 'string', description: 'The rage of boss' },
                      ...(context.document && {
                          [URI.parse(context.document.uri).path]: {
                              type: 'string',
                              description: `In a text that starts with ${context.document.text.substring(0, 5)}`,
                          },
                      }),
                  } as Schema)
                : {},
    } as Parameters<typeof convertSchema>[2]);

    let plugins: unknown;
    suiteSetup(async () => {
        setSettings(extensionSettings);
        const config = vscode.workspace.getConfiguration('MythicScribe');
        plugins = config.inspect('enabledPlugins')?.globalValue;
        await config.update(
            'enabledPlugins',
            { ...(plugins as object), [OFF]: false },
            vscode.ConfigurationTarget.Global
        );
    });
    suiteTeardown(() =>
        vscode.workspace
            .getConfiguration('MythicScribe')
            .update('enabledPlugins', plugins, vscode.ConfigurationTarget.Global)
    );

    /** The text without `|`, and the line and column where `|` was. */
    function place(text: string): { text: string; line: number; character: number } {
        const split = splitCursor(text);
        const before = split.text.substring(0, split.offset).split('\n');
        return {
            text: split.text,
            line: before.length - 1,
            character: before[before.length - 1].length,
        };
    }

    /** The description of what is on the line of `|`. */
    function here(text: string, options?: SearchOptions): string | undefined {
        const at = place(text);
        return findElement(at.text, at.line, schema, options)?.element?.description;
    }

    /** What can go where `|` is, on a line of its own: the options, `-`, or `map`; and the column. */
    function options(
        text: string,
        options?: SearchOptions
    ): [string[] | string, number] | undefined {
        const at = place(text);
        const found = findOptions(at.text, at.line, at.character, schema, options);
        if (!found) {
            return undefined;
        }
        const what =
            found.kind === 'options'
                ? Object.keys(found.options)
                : found.kind === 'list'
                  ? '-'
                  : 'map';
        return [what, found.column];
    }

    suite('what is here', () => {
        test('an option in a section', () => {
            assert.strictEqual(here('mob:\n  BossBar:\n    Ti|tle: x'), 'The title');
            assert.strictEqual(here('mob:\n  Boss|Bar:'), 'The bar');
        });

        test('the top-level keys are names, except in a whole-file Schema', () => {
            assert.strictEqual(here('Boss|Bar:'), undefined);
            const whole = { wholeFile: true };
            assert.strictEqual(here('Boss|Bar:\n  Title: x', whole), 'The bar');
            assert.strictEqual(here('BossBar:\n  Tit|le: x', whole), 'The title');
        });

        test('every field of a list entry, also the one on the line of the dash (B19)', () => {
            const set = 'set:\n  Bonuses:\n  - Pieces: 2\n    Stats:\n    - HEALTH 5\n';
            const line = (n: number) => {
                const lines = set.split('\n');
                lines[n] = '|' + lines[n];
                return lines.join('\n');
            };
            assert.strictEqual(here(line(2)), 'The pieces');
            assert.strictEqual(here(line(3)), 'The stats');
            // A line that is an element of a list: the list.
            assert.strictEqual(here(line(4)), 'The stats');
            assert.strictEqual(here('set:\n  Bonuses:\n  - |'), 'The bonuses');
            assert.strictEqual(
                here('set:\n  Bonuses:\n    - Pieces: 2\n    - Pie|ces: 3'),
                'The pieces'
            );
        });

        test('a key after the entry of a list is not in it', () => {
            assert.strictEqual(here('set:\n  Bonuses:\n  - Pieces: 2\n  Boss|Bar:'), 'The bar');
        });

        test('a name that the user chooses (WILDKEY)', () => {
            assert.strictEqual(here('mob:\n  Trades:\n    first:\n      Max|Uses: 1'), 'The uses');
            assert.strictEqual(here('mob:\n  Trades:\n    fir|st:'), 'A trade');
        });

        test('a name from an Enum (ARRAYKEY), without changing the Schema (B14)', () => {
            assert.strictEqual(here('mob:\n  Attributes:\n    DAM|AGE: 1'), 'The damage');
            assert.strictEqual(here('mob:\n  Attributes:\n    AR|MOR: 1'), 'The armor');
            assert.strictEqual(here('mob:\n  Attributes:\n    OTH|ER: 1'), undefined);
            const inner = (schema.Attributes as { keys: Schema }).keys;
            assert.strictEqual(
                inner[SchemaElementSpecialKeys.ARRAYKEY]!.description,
                'An attribute'
            );
        });

        test('what is not a key', () => {
            assert.strictEqual(here('mob:\n  Bonuses:\n  - skill:Fire|ball'), 'The bonuses');
            assert.strictEqual(here('mob:\n  Bonuses:\n  - message{m="a: b"}|'), 'The bonuses');
            assert.strictEqual(here('mob:\n  Unknown:\n    Tit|le: x'), undefined);
        });

        test('comments and blank lines are skipped', () => {
            const text = 'mob:\n# a comment\n\n  BossBar:\n  # another\n    Tit|le: x  # end';
            assert.strictEqual(here(text), 'The title');
            assert.strictEqual(here('mob:\n  BossBar:\r\n    Tit|le: x\r\n'), 'The title');
        });

        test('an option of a plugin that is off is found, and not offered', () => {
            const at = place('mob:\n  Extra:\n    Inn|er: x');
            const found = findElement(at.text, at.line, schema);
            assert.strictEqual(found?.element?.description, 'Inside it');
            assert.strictEqual(found?.offered, false);
        });

        test('the variables of the mob that was asked about', () => {
            assert.strictEqual(here('boss:\n  Variables:\n    ra|ge: 1'), 'The rage of boss');
            assert.strictEqual(here('other:\n  Variables:\n    ra|ge: 1'), undefined);
        });

        test('where the value starts', () => {
            const value = (text: string) => {
                const at = place(text);
                return findElement(at.text, at.line, schema)?.valueStart;
            };
            assert.strictEqual(value('mob:\n  BossBar:\n    Title: |x'), 10);
            assert.strictEqual(value('mob:\n  Bonuses:\n  - Pieces: |2'), 11);
            assert.strictEqual(value('mob:\n  Bonuses:\n  - |x'), 4);
        });
    });

    suite('what can go here', () => {
        test('the options of a section, one indent to the right', () => {
            assert.deepStrictEqual(options('mob:\n  BossBar:\n    |'), [['Title'], 4]);
            assert.deepStrictEqual(options('mob:\n  BossBar:\n  |'), [['Title'], 4]);
            assert.deepStrictEqual(options('mob:\n  |')?.[1], 2);
        });

        test('below an option with no options of its own, its siblings', () => {
            assert.deepStrictEqual(options('mob:\n  BossBar:\n    Title: x\n    |'), [
                ['Title'],
                4,
            ]);
        });

        test('at the top, nothing, except in a whole-file Schema', () => {
            assert.strictEqual(options('|'), undefined);
            const whole = options('|', { wholeFile: true });
            assert.deepStrictEqual(whole?.[1], 0);
            assert.ok(Array.isArray(whole?.[0]) && whole[0].includes('BossBar'));
        });

        test('in a list entry, its fields (B19)', () => {
            const entry = 'set:\n  Bonuses:\n  - Pieces: 2\n';
            assert.deepStrictEqual(options(entry + '    |'), [['Pieces', 'Stats'], 4]);
            assert.deepStrictEqual(options(entry + '    Stats:\n    - A\n    |'), ['-', 4]);
            assert.deepStrictEqual(options(entry + '  |'), ['-', 2]);
            assert.deepStrictEqual(options('set:\n  Bonuses:\n  |'), ['-', 2]);
        });

        test('below a name that the user chooses (WILDKEY)', () => {
            assert.deepStrictEqual(options('mob:\n  Trades:\n    first:\n      |'), [
                ['MaxUses'],
                6,
            ]);
        });

        test('below a name from an Enum, its siblings (B13)', () => {
            const found = options('mob:\n  Attributes:\n    DAMAGE: 1\n    |');
            assert.deepStrictEqual(found, [[SchemaElementSpecialKeys.ARRAYKEY], 4]);
        });

        test('below a section with maxDepth, only its options', () => {
            const variables = 'boss:\n  Variables:\n    custom: 1\n';
            assert.deepStrictEqual(options(variables + '    |'), [['rage'], 4]);
            // Asked in a document, the variables are those of that document.
            const uri = 'untitled:bosses.yml';
            assert.deepStrictEqual(options(variables + '    |', { uri }), [
                ['rage', 'bosses.yml'],
                4,
            ]);
            assert.strictEqual(
                here('boss:\n  Variables:\n    bos|ses.yml: 1', { uri }),
                'In a text that starts with boss:'
            );
            assert.deepStrictEqual(options(variables + '      |'), [['rage'], 4]);
            assert.deepStrictEqual(options('other:\n  Variables:\n    |'), [[], 4]);
        });

        test('a key of a map', () => {
            assert.deepStrictEqual(options('mob:\n  Drops:\n    |'), ['map', 4]);
        });

        test('nothing of a plugin that is off', () => {
            assert.strictEqual(options('mob:\n  Extra:\n    |'), undefined);
            assert.deepStrictEqual(options('mob:\n  Pets:\n    |'), [['Shown'], 4]);
        });
    });

    suite('each key of a text', () => {
        test('with its element, also in a list entry and below a name from an Enum', () => {
            const text = 'set:\n  Bonuses:\n  - Pieces: 2\n    Stats:\n  Attributes:\n    ARMOR: 1';
            const keys = findKeys(text, schema).map(({ name, indent, element }) => [
                name,
                indent,
                element?.description,
            ]);
            assert.deepStrictEqual(keys, [
                ['set', 0, undefined],
                ['Bonuses', 2, 'The bonuses'],
                ['Pieces', 2, 'The pieces'],
                ['Stats', 4, 'The stats'],
                ['Attributes', 2, 'The attributes'],
                ['ARMOR', 4, 'The armor'],
            ]);
        });
    });
});
