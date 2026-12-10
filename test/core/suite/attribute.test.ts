import * as assert from 'assert';

import {
    MythicAttribute,
    MythicMechanic,
    ScribeMechanicHandler,
} from '../../../src/core/datasets/ScribeMechanic';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { readLegacyMechanics } from '../../../src/core/datasets/legacyDatasets';
import { Attribute } from '../../../src/core/datasets/types/Attribute';
import { Mechanic } from '../../../src/core/datasets/types/Mechanic';

function attribute(fields: Partial<Attribute>): MythicAttribute {
    const mechanic = new MythicMechanic(
        {
            plugin: 'MythicMobs',
            class: 'TestMechanic',
            name: ['test'],
            description: '',
            link: '',
            attributes: [{ name: ['tested'], description: '', default_value: '', ...fields }],
        },
        ScribeMechanicHandler.registry.mechanic
    );
    return mechanic.getMyAttributes()[0];
}

function completions(fields: Partial<Attribute>): string[] | undefined {
    const dataset = attribute(fields).enum?.getDataset();
    return dataset && Array.from(dataset.keys());
}

suite('Attribute', () => {
    setup(() => {
        const handler = getScribeEnumHandler();
        handler.emptyDatasets();
        handler.initializeScriptedEnums();
        handler.addLambdaEnum('material', ['STONE', 'DIRT']);
    });

    suite('Completions', () => {
        test('an enum gives the values of its Enum', () => {
            assert.deepStrictEqual(completions({ type: 'enum', enum: 'material' }), [
                'STONE',
                'DIRT',
            ]);
        });

        test('a list gives the values of the Enum it is made of', () => {
            assert.deepStrictEqual(completions({ type: 'list', of: 'material' }), [
                'STONE',
                'DIRT',
            ]);
        });

        test('values are given as they are', () => {
            assert.deepStrictEqual(completions({ type: 'enum', values: ['SET', 'ADD'] }), [
                'SET',
                'ADD',
            ]);
            assert.deepStrictEqual(completions({ type: 'list', values: ['0', '1'] }), ['0', '1']);
        });

        test('one value is not taken as the name of an Enum', () => {
            assert.deepStrictEqual(completions({ type: 'enum', values: ['material'] }), [
                'material',
            ]);
        });

        test('a value with a comma stays whole', () => {
            assert.deepStrictEqual(completions({ type: 'string', values: ['a,b'] }), ['a,b']);
            assert.deepStrictEqual(completions({ type: 'string', values: ['a', 'b'] }), ['a', 'b']);
        });

        test('a range gives every number in it', () => {
            assert.deepStrictEqual(
                completions({
                    type: 'float',
                    values: ['none', { from: 0, to: 0.3, step: 0.1, decimals: 2 }],
                }),
                ['none', '0.00', '0.10', '0.20', '0.30']
            );
            assert.deepStrictEqual(
                completions({ type: 'integer', values: [{ from: -1, to: 1, step: 1 }] }),
                ['-1', '0', '1']
            );
        });

        test('a range of decimal steps goes through 0', () => {
            assert.deepStrictEqual(
                completions({ type: 'float', values: [{ from: -0.3, to: 0.3, step: 0.1 }] }),
                ['-0.3', '-0.2', '-0.1', '0', '0.1', '0.2', '0.3']
            );
            assert.deepStrictEqual(
                completions({
                    type: 'float',
                    values: [{ from: -0.9, to: 0.3, step: 0.15, decimals: 2 }],
                }),
                ['-0.90', '-0.75', '-0.60', '-0.45', '-0.30', '-0.15', '0.00', '0.15', '0.30']
            );
        });

        test('a range of very small steps is written out', () => {
            assert.deepStrictEqual(
                completions({ type: 'float', values: [{ from: 0, to: 2e-7, step: 1e-7 }] }),
                ['0', '1e-7', '2e-7']
            );
        });

        test('a range of a vector gives every point in it', () => {
            assert.deepStrictEqual(
                completions({ type: 'vector', values: [{ from: 0, to: 1, step: 1 }] }),
                ['0,0,0', '0,0,1', '0,1,0', '0,1,1', '1,0,0', '1,0,1', '1,1,0', '1,1,1']
            );
        });

        test('a range that cannot be written out gives nothing', () => {
            for (const step of [0, -1]) {
                assert.deepStrictEqual(
                    completions({ type: 'integer', values: ['a', { from: 0, to: 5, step }] }),
                    ['a']
                );
            }
            assert.deepStrictEqual(
                completions({ type: 'vector', values: [{ from: 0, to: 1000, step: 1 }] }),
                []
            );
        });

        test('a boolean gives true and false', () => {
            assert.deepStrictEqual(completions({ type: 'boolean' }), ['true', 'false']);
            assert.deepStrictEqual(completions({ type: 'boolean', codeType: 'Boolean' }), [
                'true',
                'false',
            ]);
        });

        test('other types give nothing', () => {
            assert.strictEqual(completions({ type: 'integer', codeType: 'Integer' }), undefined);
            assert.strictEqual(completions({}), undefined);
        });

        test('with no type, nothing, whatever its Java class', () => {
            assert.strictEqual(completions({ codeType: 'Boolean' }), undefined);
            assert.strictEqual(completions({ codeType: 'PlaceholderBoolean' }), undefined);
        });

        test('of the old Custom dataset format, a Java class of booleans gives true and false', () => {
            const [{ attributes }] = readLegacyMechanics([
                {
                    plugin: 'MythicMobs',
                    class: 'OldMechanic',
                    name: ['old'],
                    description: '',
                    link: '',
                    attributes: [
                        { name: ['tested'], type: 'Boolean', description: '', default_value: '' },
                    ],
                },
            ]);
            assert.deepStrictEqual(completions(attributes[0]), ['true', 'false']);
        });
    });

    test('an Enum with a special meaning is marked as such', () => {
        assert.strictEqual(
            attribute({ type: 'enum', enum: 'conditions' }).specialValue,
            'conditions'
        );
    });

    test('its description of the type is the Java class, or else the type', () => {
        assert.strictEqual(
            attribute({ type: 'integer', codeType: 'PlaceholderInteger' }).displayType,
            'PlaceholderInteger'
        );
        assert.strictEqual(attribute({ type: 'integer' }).displayType, 'integer');
        assert.strictEqual(attribute({}).displayType, undefined);
    });

    test('a Mechanic inherits the Attributes of its parent, except those marked not inheritable', async () => {
        const registry = ScribeMechanicHandler.registry.mechanic;
        const mechanic = (name: string, fields: Partial<Mechanic>): Mechanic => ({
            plugin: 'MythicMobs',
            class: name,
            name: [name],
            description: '',
            link: '',
            attributes: [],
            ...fields,
        });
        await registry.addMechanic(
            mechanic('InheritanceParent', {
                attributes: [
                    { name: ['unmarked'], description: '', default_value: '' },
                    { name: ['inherited'], description: '', default_value: '', inheritable: true },
                    {
                        name: ['notinherited'],
                        description: '',
                        default_value: '',
                        inheritable: false,
                    },
                ],
            }),
            mechanic('InheritanceChild', { extends: 'InheritanceParent' })
        );
        assert.deepStrictEqual(
            registry
                .getMechanicByName('InheritanceChild')!
                .getAttributes()
                .map((attribute) => attribute.name[0]),
            ['unmarked', 'inherited']
        );
    });

    test('an Attribute of the Dataset is not changed', () => {
        const source: Attribute = Object.freeze({
            name: ['a'],
            type: 'boolean',
            description: '',
            default_value: '',
        });
        assert.deepStrictEqual(completions(source), ['true', 'false']);
    });
});
