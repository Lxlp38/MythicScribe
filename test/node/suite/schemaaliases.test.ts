import * as assert from 'assert';

import * as vscode from 'vscode';

import { aliasErrors } from '../../../scripts/suite/checkJsons';
import { getHoverForFileElement } from '../../../src/common/cursorLocationActions/providers/hoverprovider';
import { getScribeEnumHandler } from '../../../src/common/datasets/ScribeEnum';
import { convertSchema } from '../../../src/common/datasets/schemaConversion';
import { getSchema } from '../../../src/common/datasets/schemaDatasets';
import { ScribeMechanicHandler } from '../../../src/common/datasets/ScribeMechanic';
import { addScriptedEnums } from '../../../src/common/datasets/ScriptedEnums';
import { SchemaDataset } from '../../../src/common/datasets/types/Schema';
import { getKeySchema, Schema, SchemaElementTypes } from '../../../src/common/objectInfos';
import { generateFileCompletion } from '../../../src/common/schemas/resolution/schemaResolution';
import { findOptions } from '../../../src/common/schemas/schemaElement';

// An Alias is another name of an option in the same section: the same option, which
// completion does not offer.
suite('Aliases of a Schema option', () => {
    const data: SchemaDataset = {
        Armor: {
            type: 'section',
            description: 'What the mob wears',
            aliases: ['Armour'],
            keys: { Helmet: { type: 'string', description: 'On its head' } },
        },
        Skills: {
            type: 'list',
            description: 'Its skills',
            of: 'mechanic',
            triggers: ['onDamaged'],
            aliases: ['Skill', 'Health'],
        },
        Health: { type: 'integer', description: 'How much health' },
    };
    const sources = {
        getSchema: (name: string) => (name === 'test' ? schema : {}),
        getEnum: () => undefined,
        getMobVariables: () => ({}),
    };
    const schema: Schema = convertSchema('test', data, sources);

    test('an Alias is a key with the element of its option', () => {
        const { aliasOf, ...alias } = schema.Armour;
        const { aliases, ...option } = schema.Armor;
        assert.strictEqual(aliasOf, 'Armor');
        assert.deepStrictEqual(aliases, ['Armour']);
        assert.deepStrictEqual(alias, option);
    });

    test('an Alias holds the lines and Trigger types of its option', () => {
        assert.strictEqual(schema.Skill.lines, 'mechanic');
        assert.deepStrictEqual(schema.Skill.triggers, ['onDamaged']);
    });

    test('a key of the section wins over an Alias of the same name', () => {
        assert.strictEqual(schema.Health.type, SchemaElementTypes.INTEGER);
        assert.strictEqual(schema.Health.aliasOf, undefined);
    });

    test('a section that extends another one takes its Aliases', () => {
        const extending = convertSchema(
            'other',
            { Gear: { type: 'section', description: 'd', extends: 'test' } },
            sources
        );
        const keys = getKeySchema((extending.Gear as { keys: Schema }).keys);
        assert.strictEqual(keys.Armour.aliasOf, 'Armor');
    });

    test('a key of the section it extends wins over an Alias of the same name', () => {
        const extending = convertSchema(
            'other',
            {
                Gear: {
                    type: 'section',
                    description: 'd',
                    extends: 'test',
                    keys: { Boots: { type: 'string', description: 'd', aliases: ['Health'] } },
                },
            },
            sources
        );
        const keys = getKeySchema((extending.Gear as { keys: Schema }).keys);
        assert.strictEqual(keys.Health.type, SchemaElementTypes.INTEGER);
        assert.strictEqual(keys.Health.aliasOf, undefined);
    });

    test('the Enum of the options of a file type leaves out Aliases', () => {
        const mob = getSchema('mob');
        mob.TestAlias = { ...schema.Armour };
        try {
            addScriptedEnums(getScribeEnumHandler(), ScribeMechanicHandler);
            const options = getScribeEnumHandler().getEnum('mobschema')!.getDataset();
            assert.ok(!options.has('TestAlias'));
        } finally {
            delete mob.TestAlias;
        }
    });

    test('below an Alias go the options of its option', () => {
        const found = findOptions('a:\n  Armour:\n    ', 2, 4, schema);
        assert.ok(found?.kind === 'options');
        assert.deepStrictEqual(Object.keys(found.options), ['Helmet']);
    });

    test('completion offers an option, not its Aliases', async () => {
        const document = await vscode.workspace.openTextDocument({
            language: 'yaml',
            content: 'a:\n  ',
        });
        const items = await generateFileCompletion(
            document,
            new vscode.Position(1, 2),
            { triggerKind: vscode.CompletionTriggerKind.Invoke, triggerCharacter: undefined },
            schema
        );
        const labels = (items ?? []).map(({ label }) => label);
        assert.deepStrictEqual(labels.sort(), ['Armor', 'Health', 'Skills']);
    });

    function hover(key: string): string {
        return getHoverForFileElement(key, schema[key])
            .contents.map((content) => (content as vscode.MarkdownString).value)
            .join('\n');
    }

    test('the hover of an Alias is that of its option, with its name', () => {
        const text = hover('Armour');
        assert.match(text, /Alias of `Armor`/);
        assert.match(text, /What the mob wears/);
    });

    test('the hover of an option lists its Aliases', () => {
        assert.match(hover('Skills'), /Aliases `Skill`, `Health`/);
        assert.doesNotMatch(hover('Health'), /Alias/);
    });

    suite('the data check', () => {
        test('passes Aliases that clash with nothing', () => {
            assert.deepStrictEqual(aliasErrors({ Armor: data.Armor }), []);
        });

        test('fails an Alias that is a key or another Alias of its section', () => {
            const errors = aliasErrors({
                ...data,
                Gear: { type: 'string', description: 'd', aliases: ['Armour'] },
            });
            assert.strictEqual(errors.length, 2);
            assert.match(errors[0], /^Skills: .*Health/);
            assert.match(errors[1], /^Gear: .*Armour/);
        });

        test('fails an Alias in a section below', () => {
            const errors = aliasErrors({
                Outer: {
                    type: 'section',
                    description: 'd',
                    keys: { a: { type: 'string', description: 'd', aliases: ['a'] } },
                },
            });
            assert.deepStrictEqual(
                errors.map((error) => error.split(':')[0]),
                ['Outer.a']
            );
        });

        test('fails an Alias of a name that the user chooses', () => {
            const errors = aliasErrors({
                '<name>': { type: 'string', description: 'd', aliases: ['x'] },
            });
            assert.strictEqual(errors.length, 1);
        });
    });
});
