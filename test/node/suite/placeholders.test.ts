import * as assert from 'assert';

import * as vscode from 'vscode';

import {
    initializeMetaKeywords,
    initializePlaceholders,
    mergePlaceholderDatasets,
    parseWrittenPlaceholder,
} from '../../../src/common/datasets/ScribePlaceholder';
import { toVsCompletionItem } from '../../../src/common/utils/vscodeValues';
import { Placeholder } from '../../../src/common/datasets/types/Placeholder';

function placeholder(fields: Partial<Placeholder> = {}): Placeholder {
    return { aliases: [], description: '', returnType: 'ALL', ...fields };
}

/** Whether `caster.<kind>.<value>` reads to its end, so `value` is of that kind. */
function isOfKind(kind: string, value: string): boolean {
    return parseWrittenPlaceholder(`caster.${kind}.${value}`).length === 3;
}

/** What completes after `<caster.`. */
function casterCompletionItems(): vscode.CompletionItem[] {
    const [caster] = parseWrittenPlaceholder('caster');
    return caster.generateCompletions().map(toVsCompletionItem);
}

function casterCompletions(): string[] {
    return casterCompletionItems().map(({ label }) => label.toString());
}

/** The text and the type that a completion shows beside its label. */
function shownWith(item: vscode.CompletionItem): { text: string; type?: string } {
    const { documentation } = item;
    const text = typeof documentation === 'string' ? documentation : documentation?.value;
    return { text: text ?? '', type: item.detail };
}

suite('Placeholder segments', () => {
    suiteSetup(async () => {
        await initializePlaceholders({
            'caster.vector.[Vector]': placeholder(),
            'caster.map.[Map]': placeholder(),
        });
    });

    // A written placeholder is split on `.`, so a Vector with decimals cannot be read whole.
    test('a Vector is three numbers, written without decimals or with negative numbers', () => {
        assert.ok(isOfKind('vector', '1,2,3'));
        assert.ok(isOfKind('vector', '0,-1,2'));
        assert.ok(!isOfKind('vector', '1,2'));
    });

    test('a Map is a key, an `=` and anything after it', () => {
        assert.ok(isOfKind('map', 'a=b'));
        assert.ok(isOfKind('map', 'a=b;c=d'));
        assert.ok(isOfKind('map', 'a=b;c'));
        assert.ok(!isOfKind('map', 'ab'));
        assert.ok(!isOfKind('map', '=b'));
    });
});

suite('Placeholders', () => {
    test("a placeholder's aliases complete like its name", async () => {
        await initializePlaceholders({
            'caster.absorption': placeholder({ aliases: ['caster.absorb'] }),
        });
        assert.deepStrictEqual(casterCompletions(), ['absorption', 'absorb']);
        assert.strictEqual(parseWrittenPlaceholder('caster.absorb').length, 2);
    });

    test('a placeholder completes with its description and the type it returns', async () => {
        await initializePlaceholders({
            'caster.absorption': placeholder({
                description: 'The absorption health',
                returnType: 'Double',
            }),
        });
        const [absorption] = casterCompletionItems();
        assert.deepStrictEqual(shownWith(absorption), {
            text: 'The absorption health',
            type: 'Double',
        });
    });
});

suite('The Placeholder Datasets of the Plugins', () => {
    test('a later Plugin of meta/plugins.json replaces the text of a placeholder of the same name', () => {
        const merged = mergePlaceholderDatasets(
            [
                {
                    plugin: 'mythiccrucible',
                    dataset: { 'item.amount': placeholder({ description: 'Crucible' }) },
                },
                {
                    plugin: 'mythicmobs',
                    dataset: {
                        'item.amount': placeholder({ description: 'MythicMobs' }),
                        'caster.name': placeholder(),
                    },
                },
                { plugin: 'unlisted', dataset: { 'caster.hp': placeholder() } },
            ],
            ['MythicMobs', 'ModelEngine', 'MythicCrucible']
        );
        assert.deepStrictEqual(Object.keys(merged), ['item.amount', 'caster.name', 'caster.hp']);
        assert.strictEqual(merged['item.amount'].description, 'Crucible');
    });
});

suite('Meta keywords', () => {
    test('a Meta keyword completes after a placeholder of its type, with what it returns', async () => {
        await initializePlaceholders({
            'caster.absorption': placeholder({ returnType: 'Double' }),
            'caster.name': placeholder({ returnType: 'String' }),
        });
        await initializeMetaKeywords([
            {
                keyword: 'round',
                originType: 'DOUBLE',
                returnType: 'INTEGER',
                returnValue: 'The value rounded to an integer',
            },
        ]);
        const [, absorption] = parseWrittenPlaceholder('caster.absorption');
        const [round] = absorption.generateCompletions().map(toVsCompletionItem);
        assert.strictEqual(round.label, 'round');
        assert.deepStrictEqual(shownWith(round), {
            text: 'The value rounded to an integer',
            type: 'INTEGER',
        });
        const [, name] = parseWrittenPlaceholder('caster.name');
        assert.deepStrictEqual(name.generateCompletions(), []);
    });

    suite('with arguments', () => {
        suiteSetup(async () => {
            await initializePlaceholders({ 'caster.var.[VariableName]': placeholder() });
            await initializeMetaKeywords([
                {
                    keyword: 'indexof{value=[String]}',
                    originType: 'STRING',
                    returnType: 'INTEGER',
                    returnValue: '',
                },
                { keyword: 'formatted', originType: 'ALL', returnType: 'STRING', returnValue: '' },
                {
                    keyword: 'remove{value=text}',
                    originType: 'STRING',
                    returnType: 'STRING',
                    returnValue: '',
                },
                {
                    keyword: 'clamp{min=[Float];max=[Float]}',
                    originType: 'ALL',
                    returnType: 'STRING',
                    returnValue: '',
                },
            ]);
        });

        /** The segments that a written placeholder reads to. */
        function readSegments(written: string): string[] {
            return parseWrittenPlaceholder(written).map((node) => node.toString());
        }

        test('a placeholder with two Meta keywords with arguments reads to its end', () => {
            assert.deepStrictEqual(
                readSegments('caster.var.x.indexof{value=a}.formatted.remove{value=b}'),
                ['caster', 'var', '[variablename]', 'indexof', 'formatted', 'remove']
            );
        });

        test('a placeholder with one Meta keyword with arguments reads to its end', () => {
            assert.deepStrictEqual(readSegments('caster.var.x.indexof{value=a}.formatted'), [
                'caster',
                'var',
                '[variablename]',
                'indexof',
                'formatted',
            ]);
        });

        test('a Meta keyword with several arguments keeps its identifier', () => {
            assert.deepStrictEqual(readSegments('caster.var.x.clamp{min=1;max=2}'), [
                'caster',
                'var',
                '[variablename]',
                'clamp',
            ]);
        });
    });
});
