import * as assert from 'assert';

import type { CompletionItem } from 'vscode-languageserver-types';

import { splitCursor } from '../cursorMarker';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import {
    initializeMetaKeywords,
    initializePlaceholders,
    mergePlaceholderDatasets,
    parseWrittenPlaceholder,
    placeholderCompletionsAt,
} from '../../../src/core/datasets/ScribePlaceholder';
import type { Placeholder } from '../../../src/core/datasets/types/Placeholder';

function placeholder(fields: Partial<Placeholder> = {}): Placeholder {
    return { aliases: [], description: '', returnType: 'ALL', ...fields };
}

/** Each segment that a written placeholder reads to, as `node name start-end`. */
function segmentsOf(written: string): string[] {
    return parseWrittenPlaceholder(written).segments.map(
        ({ node, name, start, end }) => `${node} ${name} ${start}-${end}`
    );
}

suite('A written placeholder', () => {
    suiteSetup(() => {
        getScribeEnumHandler().emptyDatasets();
        getScribeEnumHandler().addLambdaEnum('stat', ['STR']);
        initializePlaceholders({
            'caster.stat.[Stat]': placeholder(),
            'caster.var.[VariableName]': placeholder(),
        });
        initializeMetaKeywords([
            {
                keyword: 'clamp{min=[Float];max=[Float]}',
                originType: 'ALL',
                returnType: 'STRING',
                returnValue: '',
            },
        ]);
    });
    suiteTeardown(() => getScribeEnumHandler().emptyDatasets());

    test('each segment, with its place', () => {
        assert.deepStrictEqual(parseWrittenPlaceholder('caster.stat.STR').parsed, true);
        assert.deepStrictEqual(segmentsOf('caster.stat.STR'), [
            'caster caster 0-6',
            'stat stat 7-11',
            '[stat] STR 12-15',
        ]);
    });

    test('a segment with arguments: its name without them, its place with them', () => {
        assert.deepStrictEqual(segmentsOf('caster.var.x.clamp{min=1;max=2}'), [
            'caster caster 0-6',
            'var var 7-10',
            '[variablename] x 11-12',
            'clamp clamp 13-31',
        ]);
    });

    test('a `.` in an argument group does not end the segment', () => {
        const parsed = parseWrittenPlaceholder('caster.var.x.clamp{min=1.5;max=2.5}');
        assert.strictEqual(parsed.parsed, true);
        assert.deepStrictEqual(segmentsOf('caster.var.x.clamp{min=1.5;max=2.5}'), [
            'caster caster 0-6',
            'var var 7-10',
            '[variablename] x 11-12',
            'clamp clamp 13-35',
        ]);
    });

    test('the segments up to the first unknown one, and that it did not parse', () => {
        const parsed = parseWrittenPlaceholder('caster.nothing.STR');
        assert.strictEqual(parsed.parsed, false);
        assert.deepStrictEqual(segmentsOf('caster.nothing.STR'), ['caster caster 0-6']);
    });
});

/** The labels that complete at the `|` of a row. */
function labelsAt(rowWithCursor: string): string[] | undefined {
    const { text, offset } = splitCursor(rowWithCursor);
    return placeholderCompletionsAt(text, offset)?.map(({ label }) => label);
}

suite('Placeholder completions', () => {
    suiteSetup(() => {
        initializePlaceholders({
            'caster.name': placeholder(),
            'caster.var.[VariableName]': placeholder(),
            'target.name': placeholder(),
        });
        initializeMetaKeywords([]);
    });

    test('after `<`, the first segments, with that of the Custom Placeholders', () => {
        assert.deepStrictEqual(labelsAt('  - message{m=<|'), ['caster', 'target', 'placeholder']);
    });

    test("after a known segment's `.`, the segments that follow it", () => {
        assert.deepStrictEqual(labelsAt('  - message{m=<caster.|'), ['name', 'var']);
    });

    test('after an unknown segment, none', () => {
        assert.strictEqual(labelsAt('  - message{m=<nothing.|'), undefined);
        assert.strictEqual(labelsAt('  - message{m=<caster.nothing.|'), undefined);
    });

    test('while a segment is written, those that can be written there', () => {
        assert.deepStrictEqual(labelsAt('  - message{m=<cas|'), [
            'caster',
            'target',
            'placeholder',
        ]);
        assert.deepStrictEqual(labelsAt('  - message{m=<caster.na|'), ['name', 'var']);
    });

    test('outside a placeholder, none', () => {
        assert.strictEqual(labelsAt('  - message{m=caster.|'), undefined);
        assert.strictEqual(labelsAt('  - message{m=<caster.name> and.|'), undefined);
    });
});

suite('Placeholder segments', () => {
    suiteSetup(() => {
        initializePlaceholders({
            'caster.vector.[Vector]': placeholder(),
            'caster.map.[Map]': placeholder(),
        });
    });

    /** Whether `caster.<kind>.<value>` reads to its end, so `value` is of that kind. */
    function isOfKind(kind: string, value: string): boolean {
        return parseWrittenPlaceholder(`caster.${kind}.${value}`).parsed;
    }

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

/** The text and the type that a completion shows beside its label. */
function shownWith(item: CompletionItem): { text: string; type?: string } {
    const { documentation } = item;
    const text = typeof documentation === 'string' ? documentation : documentation?.value;
    return { text: text ?? '', type: item.detail };
}

suite('Placeholders', () => {
    test("a placeholder's aliases complete like its name", () => {
        initializePlaceholders({
            'caster.absorption': placeholder({ aliases: ['caster.absorb'] }),
        });
        assert.deepStrictEqual(labelsAt('<caster.|'), ['absorption', 'absorb']);
        assert.strictEqual(parseWrittenPlaceholder('caster.absorb').parsed, true);
    });

    test('a placeholder completes with its description and the type it returns', () => {
        initializePlaceholders({
            'caster.absorption': placeholder({
                description: 'The absorption health',
                returnType: 'Double',
            }),
        });
        const [absorption] = placeholderCompletionsAt('<caster.', 8)!;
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
    test('a Meta keyword completes after a placeholder of its type, with what it returns', () => {
        initializePlaceholders({
            'caster.absorption': placeholder({ returnType: 'Double' }),
            'caster.name': placeholder({ returnType: 'String' }),
        });
        initializeMetaKeywords([
            {
                keyword: 'round',
                originType: 'DOUBLE',
                returnType: 'INTEGER',
                returnValue: 'The value rounded to an integer',
            },
        ]);
        const [round] = placeholderCompletionsAt('<caster.absorption.', 19)!;
        assert.strictEqual(round.label, 'round');
        assert.deepStrictEqual(shownWith(round), {
            text: 'The value rounded to an integer',
            type: 'INTEGER',
        });
        assert.deepStrictEqual(labelsAt('<caster.name.|'), []);
    });

    suite('with arguments', () => {
        suiteSetup(() => {
            initializePlaceholders({ 'caster.var.[VariableName]': placeholder() });
            initializeMetaKeywords([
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
            return parseWrittenPlaceholder(written).segments.map(({ node }) => node.toString());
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

        test('after a Meta keyword with arguments, the Meta keywords of what it returns', () => {
            const labels = labelsAt('<caster.var.x.remove{value=a.b}.|');
            assert.ok(labels?.includes('indexof'), labels?.join());
            assert.ok(labels?.includes('formatted'), labels?.join());
        });

        test('in an argument group, none', () => {
            assert.strictEqual(labelsAt('<caster.var.x.clamp{min=1.|'), undefined);
        });
    });

    suite('after the name of a variable', () => {
        suiteSetup(() => {
            initializePlaceholders({
                'newscope.var.[VariableName]': placeholder({ returnType: 'STRING' }),
                'caster.furniture.var.[VariableName]': placeholder({ returnType: 'STRING' }),
                'caster.name': placeholder({ returnType: 'STRING' }),
            });
            initializeMetaKeywords([
                { keyword: 'round', originType: 'DOUBLE', returnType: 'INTEGER', returnValue: '' },
                { keyword: 'size', originType: 'LIST', returnType: 'INTEGER', returnValue: '' },
            ]);
        });

        test('of any scope, every Meta keyword', () => {
            assert.deepStrictEqual(labelsAt('<newscope.var.x.|'), ['round', 'size']);
        });

        test('of a scope two deep, every Meta keyword', () => {
            assert.deepStrictEqual(labelsAt('<caster.furniture.var.x.|'), ['round', 'size']);
        });

        test('after another placeholder, only those of its type', () => {
            assert.deepStrictEqual(labelsAt('<caster.name.|'), []);
        });
    });
});
