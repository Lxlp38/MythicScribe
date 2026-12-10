import * as assert from 'assert';

import { splitCursor } from '../cursorMarker';
import { assertQuick, blankRows } from '../quick';
import { addComposedEnums } from '../../../src/core/datasets/composedEnums';
import { setConditionActions } from '../../../src/core/datasets/conditionActions';
import { convertSchema } from '../../../src/core/datasets/schemaConversion';
import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { initializePlaceholders } from '../../../src/core/datasets/ScribePlaceholder';
import type { Enum } from '../../../src/core/datasets/types/Enum';
import type { SchemaDataset } from '../../../src/core/datasets/types/Schema';
import { setFileTypes } from '../../../src/core/fileType';
import {
    findLinkAt,
    findLinks,
    isBuiltInName,
    isLink,
    isNamed,
    kindsOf,
    Link,
    LinkFileType,
} from '../../../src/core/links';
import { useShippedComposedEnums, useShippedFileTypes } from '../shippedDatasets';

const description = '';

function fileType(key: string, data: SchemaDataset = {}): LinkFileType {
    const lineKeys: Record<string, string[]> = {
        mechanic: ['Skills'],
        condition: ['Conditions'],
    };
    return {
        key,
        schema: convertSchema(key, data, {
            getSchema: () => ({}),
            getEnum: () => undefined,
            getMobVariables: () => ({}),
        }),
        lineKeys: (lines) => lineKeys[lines] ?? [],
    };
}

/** Each Link as `<kind> <registry> <name>`, after checking that its place holds the name. */
function links(type: LinkFileType, ...lines: string[]): string[] {
    const text = lines.join('\n');
    return findLinks(text, type).map(({ kind, registry, name, start, end }) => {
        assert.strictEqual(text.substring(start, end), name);
        return `${kind} ${registry} ${name}`;
    });
}

/** The Link at the `|` in the text, as `<registry> <name>`. */
function linkAt(type: LinkFileType, textWithCursor: string): string | undefined {
    const { text, offset } = splitCursor(textWithCursor);
    const link = findLinkAt(text, offset, type);
    if (link) {
        assert.strictEqual(text.substring(link.start, link.end), link.name);
    }
    return link && `${link.registry} ${link.name}`;
}

// The module reads plain text: no document, no editor.
suite('Links', () => {
    // A name is a kind of Node while the Datasets in use say so.
    suiteSetup(() => useShippedFileTypes());
    // An Enum draws from Nodes while the Datasets in use say so.
    useShippedComposedEnums();

    suite('Options', () => {
        const mob = fileType('mob', {
            Skill: { type: 'enum', enum: 'metaskill', description },
            Set: { type: 'enum', enum: 'equipmentset', description },
            Base: { type: 'enum', enum: 'mythicitem', description },
            Material: { type: 'enum', enum: 'item', description },
            Head: { type: 'enum', enum: 'block', description },
            Spells: { type: 'list', of: 'spell', description },
            Cost: { type: 'list', of: 'reagent', description },
            Mount: { type: 'enum', enum: 'mob', description },
            Template: { type: 'csv', of: 'mob', template: true, description },
            Parents: { type: 'list', of: 'mob', template: true, description },
            Type: { type: 'csv', of: 'mob', description },
            Stats: { type: 'list', of: 'stat', description },
            Color: { type: 'enum', enum: 'color', description },
            Drops: {
                type: 'list',
                description,
                parts: [
                    { type: 'enum', enum: 'item', description },
                    { type: 'integer', description },
                ],
            },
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
        });

        test('an option that names one thing', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Mount: Zed', '  Set: "Iron"'), [
                'option mob Zed',
                'option equipmentset Iron',
            ]);
        });

        test('the Composed Enum of an option says which kind of Node it names', () => {
            assert.deepStrictEqual(
                links(mob, 'a:', '  Base: Sword', '  Head: Ore', '  Spells:', '  - Fire'),
                ['option item Sword', 'option item Ore', 'option metaskill Fire']
            );
            assert.deepStrictEqual(links(mob, 'a:', '  Material: STONE', '  Color: RED'), [
                'option item STONE',
            ]);
        });

        test('a reagent name is found, whether or not a file defines it', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Cost:', '  - HEALTH 5'), [
                'option reagent HEALTH',
            ]);
        });

        test('the first word of a drop', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Drops:', '  - exp 10', '  - Sword 1'), [
                'drop item exp',
                'drop item Sword',
            ]);
        });

        test('the templates of a Node', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Template: A, B'), [
                'template mob A',
                'template mob B',
            ]);
        });

        test('an Option holds templates when its Schema says `template`, whatever its name', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Parents:', '  - A', '  Mount: B'), [
                'template mob A',
                'option mob B',
            ]);
            const stat = fileType('stat', {
                Template: { type: 'csv', of: 'stat', description },
            });
            assert.deepStrictEqual(links(stat, 'a:', '  Template: A'), ['option stat A']);
        });

        test('several values separated by commas', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Type: A,B , C'), [
                'option mob A',
                'option mob B',
                'option mob C',
            ]);
        });

        test('a list ends at the next key, and a comment does not end it', () => {
            const found = links(
                mob,
                'a:',
                '  Stats:',
                '  - HEALTH 5',
                '  # - NOT',
                '',
                '  - ARMOR 2',
                '  Skill: X # Y',
                '  - NO'
            );
            assert.deepStrictEqual(found, [
                'option stat HEALTH',
                'option stat ARMOR',
                'option metaskill X',
            ]);
        });

        test('a list on one line', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Stats: [HEALTH, ARMOR 2]'), [
                'option stat HEALTH',
                'option stat ARMOR',
            ]);
            assert.deepStrictEqual(links(mob, 'a:', '  Stats: []'), []);
        });

        test('the parts of a line', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Pairs:', '  - 5 Boss', '  - 3'), [
                'option mob Boss',
            ]);
            assert.deepStrictEqual(links(mob, 'a:', '  Pairs:', '  - 5{a=1; b=2} Boss'), [
                'option mob Boss',
            ]);
        });

        test('an option in a section below a chosen name', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Buttons:', '    first:', '      Skill: Y'), [
                'option metaskill Y',
            ]);
        });

        test('a placeholder, nothing or an unknown option is no Link', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Skill: <skill.x>', '  Set:'), []);
            assert.deepStrictEqual(links(mob, 'a:', '  Unknown: A'), []);
        });

        test('each Node of the text', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  Mount: B', 'b:', '  Mount: A'), [
                'option mob B',
                'option mob A',
            ]);
        });

        test('options whose values hold more than a name', () => {
            assert.deepStrictEqual(links(fileType('reagent'), 'Mana:', '  MaxValue: stat.MAX'), [
                'option stat MAX',
            ]);
            const archetype = fileType('archetype');
            assert.deepStrictEqual(
                links(
                    archetype,
                    'Mage:',
                    '  Bindings:',
                    '  - 1 Fireball',
                    '  - 2 Frost',
                    '  Other: x'
                ),
                ['option metaskill Fireball', 'option metaskill Frost']
            );
        });

        test('the list of Bindings holds blank rows and entries at any indent, and nothing else', () => {
            const archetype = fileType('archetype');
            // A blank row, a comment row and an entry at a lesser indent stay in the list.
            assert.deepStrictEqual(
                links(
                    archetype,
                    'Mage:',
                    '  Bindings: # the spells',
                    '  - 1 Fireball',
                    ' \t',
                    '- 2 Outer',
                    '  # - 3 Hidden',
                    '  - 4 AfterComment'
                ),
                [
                    'option metaskill Fireball',
                    'option metaskill Outer',
                    'option metaskill AfterComment',
                ]
            );
            // A deeper row that is not an entry ends it.
            assert.deepStrictEqual(
                links(archetype, 'Mage:', '  Bindings:', '  - 1 Fireball', '    a: b', '  - 2 X'),
                ['option metaskill Fireball']
            );
            // The key row holds nothing else, and an indented key just after a list opens none.
            assert.deepStrictEqual(
                links(archetype, 'Mage:', '  Bindings: x', '  - 1 Fireball'),
                []
            );
            assert.deepStrictEqual(
                links(archetype, 'a:', '  Bindings:', '  - 1 F', '  Bindings:', '  - 2 G'),
                ['option metaskill F']
            );
        });
    });

    suite('Mechanic lines', () => {
        const skills = fileType('metaskill');

        suiteSetup(async () => {
            const enums = getScribeEnumHandler();
            ['mob', 'reagent', 'spell', 'stat'].forEach((name) => enums.addLambdaEnum(name, []));
            const attribute = (name: string, enumName?: string) => ({
                name: [name],
                description,
                default_value: '',
                ...(enumName ? { type: 'enum' as const, enum: enumName } : {}),
            });
            const mechanic = (name: string, attributes: ReturnType<typeof attribute>[]) =>
                ScribeMechanicHandler.registry.mechanic.addMechanic({
                    plugin: 'MythicMobs',
                    class: name,
                    name: [name],
                    description,
                    link: '',
                    attributes,
                });
            await mechanic('summon', [attribute('mob', 'mob'), attribute('amount')]);
            await mechanic('modifyresource', [attribute('resource', 'reagent')]);
            await mechanic('cast', [attribute('spell', 'spell')]);
            await mechanic('skill', [attribute('s', 'metaskill')]);
            setConditionActions({
                cast: { description, argument: { type: 'enum', enum: 'metaskill' } },
                power: { description, argument: { type: 'float' } },
            } as unknown as Enum);
        });
        suiteTeardown(() => {
            ScribeMechanicHandler.emptyDatasets();
            getScribeEnumHandler().emptyDatasets();
            setConditionActions({});
        });

        test('the value of an attribute whose Enum names Nodes', () => {
            assert.deepStrictEqual(
                links(skills, 'a:', '  Skills:', '  - summon{mob=Zed;amount=2} @Self'),
                ['attribute mob Zed']
            );
            assert.deepStrictEqual(
                links(
                    skills,
                    'a:',
                    '  Skills:',
                    '  - cast{spell=Fire}',
                    '  - modifyresource{resource=HEALTH}'
                ),
                ['attribute metaskill Fire', 'attribute reagent HEALTH']
            );
        });

        test('an attribute of an object in the value of another', () => {
            assert.deepStrictEqual(
                links(skills, 'a:', '  Skills:', '  - skill{s=[ - summon{mob=Zed} ]}'),
                ['attribute mob Zed']
            );
        });

        test('an attribute outside a mechanic line, or in a comment, is no Link', () => {
            assert.deepStrictEqual(links(skills, 'a:', '  Other: summon{mob=Zed}'), []);
            assert.deepStrictEqual(links(skills, 'a:', '  Skills:', '  # - summon{mob=Zed}'), []);
        });

        test('a list of thousands of lines, each with several attributes, is read at once', () => {
            const row = '  - summon{mob=Zed;mob=Ann;mob=Bo} @Self';
            const text = ['a:', '  Skills:', ...Array<string>(3000).fill(row)].join('\n');
            let found: Link[] = [];
            assertQuick(() => (found = findLinks(text, skills)));
            assert.strictEqual(found.length, 9000);
        });

        test('`skill:`', () => {
            assert.deepStrictEqual(links(skills, 'a:', '  Skills:', '  - skill:Fire @Self'), [
                'skill metaskill Fire',
            ]);
        });

        test('what a condition action casts', () => {
            assert.deepStrictEqual(
                links(
                    skills,
                    'a:',
                    '  Conditions:',
                    '  - incombat true cast Fire',
                    '  - incombat true power 2'
                ),
                ['conditionAction metaskill Fire']
            );
        });

        test('a list of thousands of conditions, each with an action, is read at once', () => {
            const row = '  - incombat true cast Fire';
            const text = ['a:', '  Conditions:', ...Array<string>(5000).fill(row)].join('\n');
            let found: Link[] = [];
            assertQuick(() => (found = findLinks(text, skills)));
            assert.strictEqual(found.length, 5000);
        });

        test('a condition action is a whole word (B16)', () => {
            assert.deepStrictEqual(
                links(skills, 'a:', '  Conditions:', '  - incombat true recast Fire'),
                []
            );
            assert.strictEqual(
                linkAt(skills, 'a:\n  Conditions:\n  - incombat true recast Fi|re'),
                undefined
            );
        });

        test('a condition action outside the lines of conditions is no Link', () => {
            assert.deepStrictEqual(
                links(skills, 'a:', '  Skills:', '  - message{m=x} cast Fire'),
                []
            );
        });
    });

    suite('Placeholders', () => {
        suiteSetup(async () => {
            // A stat that the Enum holds, as a file defined it.
            addComposedEnums(getScribeEnumHandler(), [
                {
                    name: 'stat',
                    recipe: {
                        parts: [
                            { source: 'nodes', fileType: 'stat' },
                            { source: 'values', values: ['STR'] },
                        ],
                    },
                },
            ]);
            await initializePlaceholders({
                'caster.stat.[Stat]': { aliases: [], description, returnType: 'ALL' },
                'caster.name': { aliases: [], description, returnType: 'ALL' },
            });
        });
        suiteTeardown(() => getScribeEnumHandler().emptyDatasets());

        test('the segment of a placeholder whose case is an Enum of Nodes', () => {
            assert.deepStrictEqual(
                links(fileType('metaskill'), 'a:', '  Skills:', '  - message{m=<caster.stat.STR>}'),
                ['placeholder stat STR']
            );
            assert.deepStrictEqual(links(fileType('mob'), 'a:', '  Display: <caster.name>'), []);
        });

        test('the Link of a segment is at its place in the placeholder', () => {
            assert.strictEqual(
                linkAt(fileType('metaskill'), 'a:\n  Skills:\n  - message{m=<caster.stat.S|TR>}'),
                'stat STR'
            );
        });
    });

    suite('Comments', () => {
        const mob = fileType('mob');

        test('a comment that says what a Node names', () => {
            assert.deepStrictEqual(links(mob, '# @metaskill: A, B', '# @mob: C', 'a:', '  x: 1'), [
                'comment metaskill A',
                'comment metaskill B',
                'comment mob C',
            ]);
        });

        test('a comment above a key names its value', () => {
            assert.deepStrictEqual(
                links(mob, 'a:', '  Variables:', '    # @item', '    drop: Dirt'),
                ['comment item Dirt']
            );
        });

        test('a comment that only looks like a Link gives none (B15)', () => {
            assert.deepStrictEqual(links(mob, 'a:', '  # @model: x', '  # @iteration: x'), []);
        });

        test('each way of writing a comment Link in a file', () => {
            assert.deepStrictEqual(
                links(
                    mob,
                    '# @metaskill: Fireball, IceBolt',
                    '# @mob: Minion',
                    'Zed:',
                    '  Type: ZOMBIE',
                    '',
                    '  # @item',
                    '',
                    '  drop: Dirt',
                    '  Variables:',
                    '    # @mob',
                    '    boss-minion: Skeleton',
                    '    # @mob-list: A, B',
                    '    # @mob extra: C',
                    '    # @model: x',
                    '  # @item: Sword ,Shield'
                ),
                [
                    'comment metaskill Fireball',
                    'comment metaskill IceBolt',
                    'comment mob Minion',
                    'comment item Dirt',
                    'comment mob Skeleton',
                    'comment mob A',
                    'comment mob B',
                    'comment mob C',
                    'comment item Sword',
                    'comment item Shield',
                ]
            );
        });

        test('a file of 50,000 blank rows, or of `@` and 50,000 letters, is read at once', () => {
            assertQuick(() => findLinks(`# @mob${blankRows}`, mob));
            assertQuick(() => findLinks(`# @${'a'.repeat(50_000)}`, mob));
        });
    });

    suite('The Link at a place', () => {
        const mob = fileType('mob', { Mount: { type: 'enum', enum: 'mob', description } });

        test('reads the Node around the place', () => {
            const text = 'a:\n  Mount: A\nb:\n  Mount: B\n';
            assert.strictEqual(linkAt(mob, text.replace('B', 'B|')), 'mob B');
            assert.strictEqual(linkAt(mob, text.replace(': A', ': |A')), 'mob A');
            assert.strictEqual(linkAt(mob, text.replace('Mount: A', 'Mo|unt: A')), undefined);
        });
    });

    suite('Built-in names', () => {
        suiteTeardown(() => getScribeEnumHandler().emptyDatasets());

        test('a name of a list of Built-in names, whatever its capital letters', () => {
            getScribeEnumHandler().addLambdaEnum('material', ['STONE']);
            getScribeEnumHandler().addLambdaEnum('enchantment', ['sharpness']);
            assert.ok(isBuiltInName('item', 'stone'));
            assert.ok(!isBuiltInName('item', 'Sword'));
            assert.ok(isBuiltInName('enchantment', 'SHARPNESS'));
            assert.ok(!isBuiltInName('enchantment', 'DAMAGE_ALL'));
            assert.ok(!isBuiltInName('mob', 'Zed'));
        });

        test('a drop may name an item, a droptable or a drop type', () => {
            getScribeEnumHandler().addLambdaEnum('droptype', ['EXPERIENCE', 'EXP']);
            const isDefined = (registry: string, name: string) =>
                registry === 'droptable' && name === 'MyTable';
            const drop = (name: string): Link => ({
                kind: 'drop',
                registry: 'item',
                name,
                start: 0,
                end: name.length,
            });
            assert.deepStrictEqual(kindsOf(drop('MyTable')), ['item', 'droptable']);
            assert.ok(isNamed(drop('exp'), isDefined));
            assert.ok(isNamed(drop('MyTable'), isDefined));
            assert.ok(isNamed(drop('stone'), isDefined));
            assert.ok(!isNamed(drop('Nope'), isDefined));
            assert.ok(!isNamed({ ...drop('exp'), kind: 'option' }, isDefined));
        });

        test('a kind whose list is not loaded gives no warnings (B17)', () => {
            assert.strictEqual(getScribeEnumHandler().getEnum('builtinreagent'), undefined);
            assert.ok(isBuiltInName('reagent', 'HEALTH'));
        });

        test('a Built-in reagent or enchantment name is a Link only when a file defines it', () => {
            getScribeEnumHandler().addLambdaEnum('enchantment', ['sharpness']);
            const named = (registry: 'enchantment' | 'mob', name: string, defined = false) =>
                isLink({ registry, name }, () => defined);
            assert.ok(!named('enchantment', 'SHARPNESS'));
            assert.ok(named('enchantment', 'SHARPNESS', true));
            assert.ok(named('enchantment', 'DAMAGE_ALL'));
            assert.ok(named('mob', 'Zed'));
        });

        test('any File type with Built-in names has them, by the same rule', () => {
            setFileTypes({
                ward: { title: 'Wards', plugin: 'MythicMobs', nodes: true, builtInNames: 'ward' },
            });
            getScribeEnumHandler().addLambdaEnum('ward', ['NORTH']);
            try {
                assert.ok(isBuiltInName('ward', 'north'));
                assert.ok(!isLink({ registry: 'ward', name: 'NORTH' }, () => false));
                assert.ok(isLink({ registry: 'ward', name: 'NORTH' }, () => true));
                assert.ok(isLink({ registry: 'ward', name: 'SOUTH' }, () => false));
            } finally {
                useShippedFileTypes();
            }
        });
    });
});
