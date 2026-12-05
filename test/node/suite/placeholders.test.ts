import * as assert from 'assert';

import {
    initializePlaceholders,
    parseWrittenPlaceholder,
} from '../../../src/common/datasets/ScribePlaceholder';

const description = '';

/** Whether `caster.<kind>.<value>` reads to its end, so `value` is of that kind. */
function isOfKind(kind: string, value: string): boolean {
    return parseWrittenPlaceholder(`caster.${kind}.${value}`).length === 3;
}

suite('Placeholder segments', () => {
    suiteSetup(async () => {
        await initializePlaceholders(
            new Map([
                ['caster.vector.[Vector]', { description }],
                ['caster.map.[Map]', { description }],
            ])
        );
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
