import * as assert from 'assert';

import { Schema } from '../../../src/common/objectInfos';
import { convertSchema } from '../../../src/common/datasets/schemaConversion';
import { SchemaDataset } from '../../../src/common/datasets/types/Schema';
import { findSchemaLinks } from '../../../src/common/mythicnodes/utils/schemaLinks';

suite('Links from the Schemas', () => {
    const description = '';
    const data: SchemaDataset = {
        Skill: { type: 'enum', enum: 'metaskill', description },
        Set: { type: 'enum', enum: 'equipmentset', description },
        Base: { type: 'enum', enum: 'mythicitem', description },
        Material: { type: 'enum', enum: 'item', description },
        Type: { type: 'csv', of: 'mob', description },
        Stats: { type: 'list', of: 'stat', description },
        Pairs: {
            type: 'list',
            description,
            parts: [
                { type: 'integer', description },
                { type: 'enum', enum: 'mob', description },
            ],
        },
        Buttons: {
            type: 'section',
            description,
            keys: {
                '<name>': {
                    type: 'section',
                    description,
                    keys: { Skill: { type: 'enum', enum: 'metaskill', description } },
                },
            },
        },
    };
    const schema: Schema = convertSchema('test', data, {
        getSchema: () => ({}),
        getEnum: () => undefined,
        getMobVariables: () => ({}),
    });

    /** Each link as `registry name`, after checking that its place holds the name. */
    function links(...lines: string[]): string[] {
        const body = '\n' + lines.join('\n');
        return findSchemaLinks(body, schema).map(({ registry, name, line, start, end }) => {
            assert.strictEqual(body.split('\n')[line].substring(start, end), name);
            return `${registry} ${name}`;
        });
    }

    test('an option that names one thing', () => {
        assert.deepStrictEqual(links('  Skill: Fireball', '  Set: "Iron"'), [
            'metaskill Fireball',
            'equipmentset Iron',
        ]);
        assert.deepStrictEqual(links('  Base: Sword'), ['item Sword']);
    });

    test('several values separated by commas', () => {
        assert.deepStrictEqual(links('  Type: A,B , C'), ['mob A', 'mob B', 'mob C']);
    });

    test('a list ends at the next key', () => {
        const found = links('  Stats:', '  - HEALTH 5', '', '  - ARMOR 2', '  Skill: X', '  - NO');
        assert.deepStrictEqual(found, ['stat HEALTH', 'stat ARMOR', 'metaskill X']);
    });

    test('a list on one line', () => {
        assert.deepStrictEqual(links('  Stats: [HEALTH, ARMOR 2]'), ['stat HEALTH', 'stat ARMOR']);
        assert.deepStrictEqual(links('  Stats: []'), []);
    });

    test('a reagent is no link: some are in no file', () => {
        const cost: SchemaDataset = { Cost: { type: 'list', of: 'reagent', description } };
        const other = convertSchema('test', cost, {
            getSchema: () => ({}),
            getEnum: () => undefined,
            getMobVariables: () => ({}),
        });
        assert.deepStrictEqual(findSchemaLinks('\n  Cost:\n  - HEALTH 5', other), []);
    });

    test('a file whose entries have a name in the Schema', () => {
        const trees: SchemaDataset = {
            '<name>': {
                type: 'section',
                description,
                keys: { Archetypes: { type: 'list', of: 'archetype', description } },
            },
        };
        const whole = convertSchema('trees', trees, {
            getSchema: () => ({}),
            getEnum: () => undefined,
            getMobVariables: () => ({}),
        });
        const [link] = findSchemaLinks('\n  Archetypes:\n  - Mage', whole, { wholeFile: true });
        assert.deepStrictEqual([link.registry, link.name], ['archetype', 'Mage']);
    });

    test('the parts of a line', () => {
        assert.deepStrictEqual(links('  Pairs:', '  - 5 Boss', '  - 3'), ['mob Boss']);
        assert.deepStrictEqual(links('  Pairs:', '  - 5{a=1; b=2} Boss'), ['mob Boss']);
    });

    test('an option in a section below a chosen name', () => {
        assert.deepStrictEqual(links('  Buttons:', '    first:', '      Skill: Y'), [
            'metaskill Y',
        ]);
    });

    test('what may be vanilla, a placeholder or nothing is no link', () => {
        assert.deepStrictEqual(links('  Material: STONE', '  Skill: <skill.x>', '  Set:'), []);
        assert.deepStrictEqual(links('  Unknown: A'), []);
    });
});
