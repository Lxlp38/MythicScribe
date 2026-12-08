import * as assert from 'assert';

import {
    getKeySchema,
    Schema,
    SchemaElement,
    SchemaElementTypes,
} from '../../../src/common/objectInfos';
import { convertSchema, SchemaSources } from '../../../src/common/datasets/schemaConversion';
import { SchemaDataset, SchemaOption } from '../../../src/common/datasets/types/Schema';

suite('Schema conversion', () => {
    const others: Record<string, Schema> = {};
    const sources: SchemaSources = {
        getSchema: (name) => others[name] ?? {},
        getEnum: (name) => new Map(name === 'colors' ? [['RED', { description: 'r' }]] : []),
        getMobVariables: () => ({ health: element({ type: 'string' }) }),
    };

    function convert(data: Record<string, Partial<SchemaOption>>, name = 'test'): Schema {
        const full = Object.entries(data).map(([key, option]) => [
            key,
            { type: 'string', description: 'd', ...option },
        ]);
        return convertSchema(name, Object.fromEntries(full) as SchemaDataset, sources);
    }
    function element(option: Partial<SchemaOption>): SchemaElement {
        return convert({ a: option }).a;
    }
    function fields(option: Partial<SchemaOption>): object {
        const {
            description: _description,
            link: _link,
            plugin: _plugin,
            display: _display,
            ...rest
        } = element(option);
        return rest;
    }
    /** Fails unless the element is of the type, and gives it as one of it. */
    function ofType<T extends SchemaElementTypes>(
        found: SchemaElement | undefined,
        type: T
    ): Extract<SchemaElement, { type: T }> {
        assert.strictEqual(found?.type, type);
        return found as Extract<SchemaElement, { type: T }>;
    }

    test('simple types, an Enum and listed values', () => {
        assert.deepStrictEqual(fields({ type: 'boolean' }), { type: 'boolean' });
        assert.deepStrictEqual(fields({ type: 'map' }), { type: 'key_list' });
        assert.deepStrictEqual(fields({ type: 'enum', enum: 'item' }), {
            type: 'enum',
            dataset: 'item',
        });
        assert.deepStrictEqual(fields({ type: 'enum', values: ['A', 'B'] }), {
            type: 'string',
            values: ['A', 'B'],
        });
    });

    test('a range is written out', () => {
        const range = { from: 0, to: 0.2, step: 0.1, decimals: 1 };
        assert.deepStrictEqual(fields({ type: 'float', values: [range] }), {
            type: 'float',
            values: ['0.0', '0.1', '0.2'],
        });
    });

    test('lists', () => {
        assert.deepStrictEqual(fields({ type: 'list', of: 'mob' }), {
            type: 'list',
            dataset: 'mob',
        });
        assert.deepStrictEqual(fields({ type: 'list', of: 'condition' }), {
            type: 'list',
            lines: 'condition',
        });
        assert.deepStrictEqual(fields({ type: 'list', of: 'boolean' }), {
            type: 'list',
            values: ['true', 'false'],
        });
        assert.deepStrictEqual(fields({ type: 'list', of: 'integer' }), { type: 'list' });
        assert.deepStrictEqual(fields({ type: 'csv', of: 'mob' }), {
            type: 'csv',
            dataset: 'mob',
        });
    });

    test('the parts of a line', () => {
        const parts = [{ type: 'enum' as const, enum: 'item', description: 'd' }];
        const list = ofType(element({ type: 'list', parts }), SchemaElementTypes.LIST);
        const tuple = ofType(element({ type: 'tuple', parts }), SchemaElementTypes.ENTRY_LIST);
        assert.strictEqual(ofType(list.entries?.[0], SchemaElementTypes.ENUM).dataset, 'item');
        assert.strictEqual(ofType(tuple.entries[0], SchemaElementTypes.ENUM).dataset, 'item');
        assert.strictEqual(element({ type: 'tuple' }).type, 'string');
    });

    test('sections, and the entries of a list', () => {
        const keys = { b: { type: 'integer' as const, description: 'd' } };
        const section = ofType(element({ type: 'section', keys }), SchemaElementTypes.KEY);
        const sections = ofType(element({ type: 'sections', keys }), SchemaElementTypes.LIST);
        assert.strictEqual(getKeySchema(section.keys).b.type, 'integer');
        assert.strictEqual(getKeySchema(sections.keys!).b.type, 'integer');
    });

    test('a name that the user chooses', () => {
        const any = convert({ '<name>': { type: 'section', keys: {}, display: 'Icon' } });
        assert.strictEqual(any['*KEY']!.display, 'Icon');
        const listed = convert({ '<name>': { type: 'tuple', names: 'colors' } });
        assert.deepStrictEqual([...listed['*ARRAY']!.possibleKeyValues().keys()], ['RED']);
        assert.strictEqual(listed['*KEY'], undefined);
    });

    test('a section takes the options of another one', () => {
        others.item = convert({
            Attributes: {
                type: 'section',
                keys: { All: { type: 'section', description: '', keys: { a: element_('x') } } },
            },
        });
        const { keys } = ofType(
            element({
                type: 'section',
                extends: 'item.Attributes.All',
                keys: { b: element_('own') },
            }),
            SchemaElementTypes.KEY
        );
        assert.deepStrictEqual(Object.keys(getKeySchema(keys)), ['a', 'b']);
    });

    function element_(description: string): SchemaOption {
        return { type: 'string', description };
    }

    test('a section extends its own Schema, the variables of a mob, or nothing', () => {
        const self = { type: 'section', extends: 'self', keys: {} } as const;
        others.loop = convert({ a: self, b: {} }, 'loop');
        const inner = getKeySchema(ofType(others.loop.a, SchemaElementTypes.KEY).keys);
        assert.deepStrictEqual(Object.keys(inner), ['a', 'b']);

        const variables = ofType(
            element({ type: 'section', extends: 'mobvariables', maxDepth: true }),
            SchemaElementTypes.KEY
        );
        assert.deepStrictEqual(Object.keys(getKeySchema(variables.keys)), ['health']);
        assert.strictEqual(variables.maxDepth, true);

        const broken = ofType(
            element({ type: 'section', extends: 'item.Gone.All' }),
            SchemaElementTypes.KEY
        );
        assert.deepStrictEqual(getKeySchema(broken.keys), {});
    });
});
