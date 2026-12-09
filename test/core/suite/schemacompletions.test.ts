import * as assert from 'assert';

import { type CompletionItem, MarkupKind } from 'vscode-languageserver-types';

import { splitCursor } from '../cursorMarker';
import { defaultSettings } from '../defaultSettings';
import { completionsAt } from '../../../src/core/completions';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { convertSchema } from '../../../src/core/datasets/schemaConversion';
import type { EnumDatasetValue } from '../../../src/core/datasets/types/Enum';
import type { SchemaDataset } from '../../../src/core/datasets/types/Schema';
import type { FileTypeInfo } from '../../../src/core/fileType';
import type { Schema } from '../../../src/core/objectInfos';
import { setSettings } from '../../../src/core/settings';

/** An item as the user sees it. */
interface Shown {
    label: string;
    /** The label, when the item gives no text. */
    insertText: string;
    /** The command it runs once inserted. */
    command?: string;
}

const AGAIN = 'editor.action.triggerSuggest';

/** An item that runs no command. */
function plain(label: string, insertText = label): Shown {
    return { label, insertText };
}

/** An item that asks for completions again once inserted. */
function again(label: string, insertText = label): Shown {
    return { label, insertText, command: AGAIN };
}

function shown(item: CompletionItem): Shown {
    const result: Shown = { label: item.label, insertText: item.insertText ?? item.label };
    if (item.command) {
        result.command = item.command.command;
    }
    return result;
}

function byLabel(a: Shown, b: Shown): number {
    const key = (shown: Shown) => `${shown.label}\u0000${shown.insertText}`;
    return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
}

function schemaOf(
    data: SchemaDataset,
    getEnum: (name: string) => Map<string, EnumDatasetValue> | undefined = () => undefined
): Schema {
    return convertSchema('mob', data, {
        getSchema: () => ({}),
        getEnum,
        getMobVariables: () => ({}),
    });
}

/** The items at the `|` of the text of a file of the Schema, with an indent of 2. */
function itemsAt(
    textWithCursor: string,
    schema: Schema,
    trigger?: string
): CompletionItem[] | undefined {
    const { text, offset } = splitCursor(textWithCursor);
    const fileType: FileTypeInfo = {
        key: 'mob',
        schema,
        lineKeys: () => [],
        triggerTypes: new Map(),
    };
    return completionsAt(text, offset, fileType, trigger, { indent: 2 });
}

function offered(textWithCursor: string, schema: Schema, trigger?: string): Shown[] {
    return (itemsAt(textWithCursor, schema, trigger) ?? []).map(shown).sort(byLabel);
}

function assertOffered(
    textWithCursor: string,
    schema: Schema,
    expected: Shown[],
    trigger?: string
): void {
    assert.deepStrictEqual(offered(textWithCursor, schema, trigger), [...expected].sort(byLabel));
}

const COLOR = 'schemacompletionscolor';

/** An option of each type that a Schema can have, and a list of mechanic lines. */
const mobSchema = schemaOf({
    Flag: { type: 'boolean', description: '' },
    Name: { type: 'string', description: '' },
    Mode: { type: 'enum', values: ['FAST', 'SLOW'], description: '' },
    Health: { type: 'integer', description: '' },
    Speed: { type: 'float', description: '' },
    Offset: { type: 'vector', description: '' },
    Tint: { type: 'rgb', description: '' },
    Color: { type: 'enum', enum: COLOR, description: '' },
    Colors: { type: 'csv', of: COLOR, description: '' },
    Tags: { type: 'list', of: COLOR, description: '' },
    Choices: { type: 'list', of: COLOR, values: ['1', '2'], description: '' },
    Words: { type: 'list', values: ['up', 'down'], description: '' },
    Options: {
        type: 'section',
        description: '',
        keys: {
            Inner: { type: 'string', description: '' },
            Deep: { type: 'section', description: '', keys: {} },
        },
    },
    Variables: { type: 'map', description: '' },
    Entry: {
        type: 'tuple',
        description: '',
        parts: [
            { type: 'enum', enum: COLOR, description: '' },
            { type: 'boolean', description: '' },
        ],
    },
    Drops: {
        type: 'sections',
        description: '',
        keys: {
            Item: { type: 'string', description: '' },
            Amount: { type: 'integer', description: '' },
        },
    },
    Skills: { type: 'list', of: 'mechanic', description: '' },
});

const COLORS = [plain('BLUE'), plain('RED')];
const BOOLEANS = [plain('false'), plain('true')];

/** Under a Node of a mob file. */
const mob = (rows: string) => `Pinned:\n${rows}`;

// What can be written under an Option, through `completionsAt`: plain text, no editor.
suite('Schema completions', () => {
    suiteSetup(() => {
        setSettings(defaultSettings());
        getScribeEnumHandler().addLambdaEnum(COLOR, ['RED', 'BLUE']);
    });
    suiteTeardown(() => getScribeEnumHandler().emptyDatasets());

    suite('on a new row', () => {
        const OPTIONS = [
            again('Choices', 'Choices:\n- $0'),
            again('Color', 'Color: $0'),
            again('Colors', 'Colors: $0'),
            again('Drops', 'Drops:\n- $0'),
            again('Entry', 'Entry: $0'),
            again('Flag', 'Flag: ${1|true,false|}$0'),
            again('Health', 'Health: $0'),
            again('Mode', 'Mode: $0'),
            again('Name', 'Name: $0'),
            again('Offset', 'Offset: $0'),
            again('Options', 'Options:\n  $0'),
            again('Skills', 'Skills:\n- $0'),
            again('Speed', 'Speed: $0'),
            again('Tags', 'Tags:\n- $0'),
            again('Tint', 'Tint: $0'),
            again('Variables', 'Variables:\n  $1: $2$0'),
            again('Words', 'Words:\n- $0'),
        ];

        test('below a Node, each option of its Schema, when asked or after a line break', () => {
            assertOffered(mob('  |'), mobSchema, OPTIONS);
            assertOffered(mob('  |'), mobSchema, OPTIONS, '\n');
        });

        test('at the start of the row, each option, indented to the Node', () => {
            assertOffered(
                mob('|'),
                mobSchema,
                OPTIONS.map(({ label, insertText, command }) => ({
                    label,
                    insertText: `  ${insertText.replaceAll('\n', '\n  ')}`,
                    command,
                }))
            );
        });

        test('after another typed character, nothing', () => {
            assert.strictEqual(itemsAt(mob('  |'), mobSchema, ' '), undefined);
        });

        test('below the key of a list, a dash', () => {
            assertOffered(mob('  Skills:\n  |'), mobSchema, [again('-', '- $0')]);
            assertOffered(mob('  Skills:\n    |'), mobSchema, [again('-', '- $0')]);
            assertOffered(mob('  Drops:\n  |'), mobSchema, [again('-', '- $0')]);
        });

        test('below a section, its options; below one with none, nothing', () => {
            assertOffered(mob('  Options:\n    |'), mobSchema, [
                again('Deep', 'Deep:\n  $0'),
                again('Inner', 'Inner: $0'),
            ]);
            assertOffered(mob('  Options:\n    Deep:\n      |'), mobSchema, []);
        });

        test('below a map, a new key', () => {
            assertOffered(mob('  Variables:\n    |'), mobSchema, [again('New Key', '$1: $2')]);
        });

        test('an option shows its default, in Markdown, and one with none shows none', () => {
            const schema = schemaOf({
                Interval: { type: 'integer', description: 'How often', default: '`20`' },
                Mode: { type: 'string', description: 'How' },
            });
            const items = itemsAt('a:\n  |', schema) ?? [];
            const documentation = (label: string) =>
                items.find((item) => item.label === label)?.documentation;
            assert.deepStrictEqual(documentation('Interval'), {
                kind: MarkupKind.Markdown,
                value: 'Default `20`',
            });
            assert.ok(items.some((item) => item.label === 'Mode'));
            assert.strictEqual(documentation('Mode'), undefined);
        });

        test('an option, not its Aliases', () => {
            const schema = schemaOf({
                Armor: { type: 'section', description: '', aliases: ['Armour'], keys: {} },
                Skills: { type: 'list', description: '', of: 'mechanic', aliases: ['Skill'] },
            });
            assert.deepStrictEqual(
                offered('a:\n  |', schema).map(({ label }) => label),
                ['Armor', 'Skills']
            );
        });

        test('for a name that the user chooses, its display, or each name of its Enum', () => {
            const chosen = schemaOf({ '<name>': { type: 'string', description: '' } });
            assertOffered('a:\n  |', chosen, [plain('New Key', '$1:')]);
            const named = schemaOf(
                { '<name>': { type: 'string', description: '', names: 'slots' } },
                () => new Map([['HEAD', { description: 'On the head' }]])
            );
            const items = itemsAt('a:\n  |', named) ?? [];
            assert.deepStrictEqual(items.map(shown), [again('HEAD', 'HEAD: $0')]);
            assert.strictEqual(items[0].detail, 'On the head');
        });
    });

    suite('after a key or a dash, when asked', () => {
        test('in a comment, or after a typed character, nothing', () => {
            assertOffered(mob('  # Flag: |'), mobSchema, []);
            assert.strictEqual(itemsAt(mob('  Flag: |'), mobSchema, ' '), undefined);
        });

        test('after a boolean, true and false', () => {
            assertOffered(mob('  Flag: |'), mobSchema, BOOLEANS);
        });

        test('after an option with listed values, the values, in their order', () => {
            const items = itemsAt(mob('  Mode: |'), mobSchema) ?? [];
            assert.deepStrictEqual(items.map(shown), [plain('FAST'), plain('SLOW')]);
            assert.deepStrictEqual(
                items.map(({ sortText }) => sortText),
                ['0000', '0001']
            );
        });

        for (const key of ['Name', 'Health', 'Speed', 'Offset', 'Tint', 'Options', 'Variables']) {
            test(`after ${key}, nothing`, () => {
                assertOffered(mob(`  ${key}: |`), mobSchema, []);
            });
        }

        test('after an Enum, its values', () => {
            assertOffered(mob('  Color: |'), mobSchema, COLORS);
        });

        test('in a csv, the values not written yet', () => {
            assertOffered(mob('  Colors: RED,|'), mobSchema, [plain('BLUE')]);
            assertOffered(mob('  Colors: red, |'), mobSchema, [plain('BLUE')]);
        });

        test('in a list of an Enum, its values, after a space that it adds if missing', () => {
            assertOffered(mob('  Tags:\n  - |'), mobSchema, COLORS);
            assertOffered(mob('  Tags:\n  -|'), mobSchema, [
                plain('BLUE', ' BLUE'),
                plain('RED', ' RED'),
            ]);
        });

        test('in a list of an Enum, nothing once the element has a value', () => {
            assertOffered(mob('  Tags:\n  - RED |'), mobSchema, []);
        });

        test('in a list of an Enum with listed values, each value then a choice of them', () => {
            assertOffered(mob('  Choices:\n  - |'), mobSchema, [
                plain('BLUE', 'BLUE ${1|1,2|}'),
                plain('RED', 'RED ${1|1,2|}'),
            ]);
        });

        test('in a list of listed values, the values', () => {
            assertOffered(mob('  Words:\n  -|'), mobSchema, [
                plain('down', ' down'),
                plain('up', ' up'),
            ]);
        });

        test('after the dash of a list of sections, the options of a section', () => {
            assertOffered(mob('  Drops:\n  - |'), mobSchema, [
                again('Amount', 'Amount: $0'),
                again('Item', 'Item: $0'),
            ]);
        });

        test('in a tuple, the values of each part, with a space before the next', () => {
            assertOffered(mob('  Entry: |'), mobSchema, [
                again('BLUE', 'BLUE '),
                again('RED', 'RED '),
            ]);
            assertOffered(mob('  Entry: RED |'), mobSchema, BOOLEANS);
            assertOffered(mob('  Entry: RED true |'), mobSchema, []);
        });

        test('in a tuple, a group in braces is not a part', () => {
            assertOffered(mob('  Entry: RED{a=1 b=2} |'), mobSchema, BOOLEANS);
        });

        test('on a list of mechanic lines, nothing', () => {
            assertOffered(mob('  Skills:\n  - |'), mobSchema, []);
        });
    });
});
