import * as assert from 'assert';

import * as sinon from 'sinon';
import type { Range } from 'vscode-languageserver-types';

import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import type { AbstractScribeEnum } from '../../../src/core/datasets/ScribeEnum';
import type { SchemaDataset } from '../../../src/core/datasets/types/Schema';
import { readNodes } from '../../../src/core/mythicnodes/readNodes';
import { mobType, nodeFileType } from '../nodeFileType';
import { assertQuick, blankRows } from '../quick';
import { shippedDatasets, useShippedComposedEnums, useShippedFileTypes } from '../shippedDatasets';

const description = '';

const uri = 'untitled:read.yml';

/** The places of a range, as `<line>:<character>`. */
function at(range: Range): string {
    return `${range.start.line}:${range.start.character}`;
}

/** The start and end of a range, as `<line>:<character>-<line>:<character>`. */
function span(range: Range): string {
    return `${at(range)}-${range.end.line}:${range.end.character}`;
}

// The reader takes plain text: no document, no editor, no scan of the workspace.
suite('Reading Nodes', () => {
    // A name is a kind of Node while the Datasets in use say so.
    suiteSetup(() => useShippedFileTypes());
    // An Enum draws from Nodes while the Datasets in use say so.
    useShippedComposedEnums();

    test("a file's text gives its Nodes, counted from the start of the file", () => {
        const text = '# A mob\nZed:\n  Health: 1\n\nRider:\n  Mount: Zed\n';
        const { nodes } = readNodes(text, mobType, uri);

        assert.deepStrictEqual(
            nodes.map(({ name }) => `${name.text} ${at(name.range)}`),
            ['Zed 1:0', 'Rider 4:0']
        );
        assert.strictEqual(nodes[0].description.text, ' A mob\n');
        assert.strictEqual(nodes[0].type, 'mob');
        assert.strictEqual(nodes[0].uri, uri);
    });

    test('each Node has its Links, with their places in the file', () => {
        const text = 'Zed:\n  Health: 1\nRider:\n  Mount: Zed\n  Template: Zed\n';
        const [zed, rider] = readNodes(text, mobType, uri).nodes;

        assert.deepStrictEqual(zed.links, []);
        assert.deepStrictEqual(
            rider.links.map(({ link, range }) => `${link.kind} ${link.name} ${at(range)}`),
            ['option Zed 3:9']
        );
        assert.deepStrictEqual(rider.templates.get('Zed')?.map(at), ['4:12']);
    });

    test('a Link in a comment above a later Node is on its own line (B8)', () => {
        const text = 'A:\n  Health: 1\n# @mob: Zed\nB:\n  Health: 1\n';
        const [a, b] = readNodes(text, mobType, uri).nodes;

        assert.deepStrictEqual(a.links, []);
        assert.deepStrictEqual(
            b.links.map(
                ({ link, range }) => `${link.registries.join('|')} ${link.name} ${at(range)}`
            ),
            ['mob Zed 2:8']
        );
    });

    test('a template named twice is a finding on its own line, in any Node (B9)', () => {
        const stat = nodeFileType('stat', {
            ParentStats: { type: 'list', of: 'stat', template: true, description },
        });
        const text = 'A:\n  Type: STATIC\nB:\n  ParentStats:\n  - P\n  - P\n';
        const { findings } = readNodes(text, stat, uri);

        assert.deepStrictEqual(
            findings.map(({ message, range }) => `${message} ${at(range)}`),
            ['Duplicate template P found in stat B 5:4']
        );
    });

    test('an Option whose Schema says `unique` gives a finding for a name it repeats', () => {
        const mob = nodeFileType('mob', {
            Guards: { type: 'list', of: 'mob', unique: true, description },
            Allies: { type: 'list', of: 'mob', description },
        });
        const text = 'A:\n  Guards:\n  - Zed\n  - Zed\n  Allies:\n  - Zed\n  - Zed\n';
        const { findings } = readNodes(text, mob, uri);

        assert.deepStrictEqual(
            findings.map(({ check, message, range }) => `${check} ${message} ${at(range)}`),
            ['duplicate-entry Duplicate mob Zed found in Guards of mob A 3:4']
        );
    });

    suite('Stats, as the Bundled copy writes their Schema', () => {
        const stat = () =>
            nodeFileType('stat', shippedDatasets().object<SchemaDataset>('schemas/stat.json'));

        test('`ParentStats` is no template: a plain Link to each stat', () => {
            const text = 'A:\n  ParentStats:\n  - P\n  - Q\n';
            const [a] = readNodes(text, stat(), uri).nodes;

            assert.deepStrictEqual(a.templates, new Map());
            assert.deepStrictEqual(
                a.links.map(
                    ({ link, range }) =>
                        `${link.kind} ${link.registries.join('|')} ${link.name} ${at(range)}`
                ),
                ['option stat P 2:4', 'option stat Q 3:4']
            );
        });

        test('a stat named twice in `ParentStats` is a duplicate entry', () => {
            const text = 'A:\n  ParentStats:\n  - P\n  - P\n';
            const { findings } = readNodes(text, stat(), uri);

            assert.deepStrictEqual(
                findings.map(({ check, message, range }) => `${check} ${message} ${at(range)}`),
                ['duplicate-entry Duplicate stat P found in ParentStats of stat A 3:4']
            );
        });

        test('two `TriggerStats` lines of one stat are a duplicate entry, whatever their FormulaKey', () => {
            const text = 'A:\n  TriggerStats:\n  - P x\n  - Q x\n  - P y\n';
            const { findings } = readNodes(text, stat(), uri);

            assert.deepStrictEqual(
                findings.map(({ check, message, range }) => `${check} ${message} ${at(range)}`),
                ['duplicate-entry Duplicate stat P found in TriggerStats of stat A 4:4']
            );
        });
    });

    test('a type of a random spawn named twice is a finding on its own line', () => {
        const spawn = nodeFileType('randomspawn', {
            Types: { type: 'list', of: 'mob', unique: true, description },
        });
        const text = 'A:\n  Chance: 1\nB:\n  Types:\n  - Zed\n  - Zed\n';
        const { findings } = readNodes(text, spawn, uri);

        assert.deepStrictEqual(
            findings.map(({ message, range }) => `${message} ${at(range)}`),
            ['Duplicate mob Zed found in Types of randomspawn B 5:4']
        );
    });

    test('a file can turn the reading off', () => {
        const text = '# mythicscribe-disable file-parsing\nZed:\n  Health: 1\n';
        assert.deepStrictEqual(readNodes(text, mobType, uri).nodes, []);
    });

    test('a comment in a body is not read', () => {
        const text = 'Zed:\n  Variables:\n    a: 1\n    # b: 2\n    c: 3 # d: 4\n';
        const [zed] = readNodes(text, mobType, uri).nodes;
        assert.deepStrictEqual([...(zed.metadata.get('variables') as Set<string>)], ['a', 'c']);
    });

    test('the variables of a mob are the keys right under its `Variables`', () => {
        const text = [
            'Zed:',
            '  Type: ZOMBIE',
            '  Variables:',
            '    health: 20',
            '',
            '    max-health: 40',
            '    speed_bonus:   2',
            '    # note: 1',
            '    Phase: 1 # comment: x',
            '    list:',
            '    - a: 1',
            '  Skills:',
            '  - delay 1',
        ].join('\n');
        const [zed] = readNodes(text, mobType, uri).nodes;
        assert.deepStrictEqual(
            [...(zed.metadata.get('variables') as Set<string>)],
            ['health', 'max-health', 'speed_bonus', 'Phase', 'list']
        );
    });

    test('a `Variables` of 50,000 blank rows is read at once', () => {
        const text = `Zed:\n  Variables:${blankRows}  Health: 1\n`;
        assertQuick(() => readNodes(text, mobType, uri));
    });

    suite('Marks', () => {
        const skill = nodeFileType('metaskill', { Skills: { type: 'list', description } });

        test('a delay marks its line with the time so far', () => {
            const text = 'A:\n  Skills:\n  - delay 1\nB:\n  Skills:\n  - delay 20\n  - delay 5\n';
            const { marks } = readNodes(text, skill, uri);

            assert.deepStrictEqual(
                marks.map(({ kind, range, after }) => `${kind} ${at(range)} ${after}`),
                [
                    'delayTracking 2:2 ⟶ 1 ticks',
                    'delayTracking 5:2 ⟶ 20 ticks',
                    'delayTracking 6:2 ⟶ 25 ticks',
                ]
            );
        });

        test('each delay of a metaskill, in and out of an inline metaskill', () => {
            const text = [
                'Combo:',
                '  Cooldown: 5',
                '  Skills:',
                '  - delay 10',
                '  - skill{s=[',
                '    - delay 5',
                '    - message{m=hi}',
                '    - delay 0',
                '    ]} @self',
                '  - delay 20',
                '',
                '  - delay x',
                '  - delay 0',
                '',
                '  OnCooldownSkill: Other',
                'Other:',
                '  Skills:',
                '  - delay 3',
            ].join('\n');
            const { marks } = readNodes(text, skill, uri);

            assert.deepStrictEqual(
                marks.map(({ kind, range, after }) => `${kind} ${span(range)} ${after}`),
                [
                    'delayTracking 3:2-3:12 ⟶ 10 ticks',
                    'delayTracking 5:4-5:13 ⟶ 15 ticks',
                    'delayTracking 7:4-7:13 ⟶ 15 ticks and 1 intraticks',
                    'delayTracking 9:2-9:12 ⟶ 30 ticks',
                    'delayTracking 11:2-11:11 ⟶ 30+x ticks',
                    'delayTracking 12:2-12:11 ⟶ 30+x ticks and 1 intraticks',
                    'delayTracking 17:2-17:11 ⟶ 3 ticks',
                ]
            );
        });

        test('a delay after 50,000 blank rows is read at once', () => {
            const text = `A:\n  Skills:${blankRows}  - delay 1\n`;
            assertQuick(() => readNodes(text, skill, uri));
        });

        test('a parameter of a metaskill offers to write its documentation', () => {
            const text = 'A:\n  Skills:\n  - delay 1\nB:\n  Skills:\n  - damage{a=<skill.power>}\n';
            const lenses = readNodes(text, skill, uri).marks.filter(({ command }) => command);

            assert.deepStrictEqual(
                lenses.map(({ kind, range }) => `${kind} ${at(range)}`),
                ['createMetaskillDocumentation 3:0']
            );
        });

        suite('Sounds, with no scan of the workspace before (B6)', () => {
            setup(async () => {
                await ScribeMechanicHandler.registry.mechanic.addMechanic({
                    plugin: 'MythicMobs',
                    class: 'SoundMechanic',
                    name: ['sound'],
                    description,
                    link: '',
                    attributes: [
                        { name: ['sound', 's'], description, default_value: '' },
                        { name: ['pitch', 'p'], description, default_value: '1' },
                        { name: ['volume', 'v'], description, default_value: '1' },
                    ],
                });
                const sounds = new Map<string, object>([
                    ['entity.zombie.hurt', { sounds: ['zombie/hurt1'] }],
                    // A custom Dataset can add a value without its sound files.
                    ['custom.ding', { description }],
                ]);
                const getEnum = getScribeEnumHandler().getEnum.bind(getScribeEnumHandler());
                sinon
                    .stub(getScribeEnumHandler(), 'getEnum')
                    .callsFake((name: string) =>
                        name === 'sound'
                            ? ({ getDataset: () => sounds } as unknown as AbstractScribeEnum)
                            : getEnum(name)
                    );
            });
            teardown(() => sinon.restore());

            test('a sound mechanic offers to play its sound', () => {
                const text =
                    'A:\n  Skills:\n  - delay 1\nB:\n  Skills:\n' +
                    '  - skill{s=Bar}\n  - sound{s=entity.zombie.hurt;p=2}\n';
                const lenses = readNodes(text, skill, uri).marks.filter(({ command }) => command);

                assert.deepStrictEqual(
                    lenses.map(({ kind, range, command }) => [
                        `${kind} ${at(range)}`,
                        command!.arguments![1],
                    ]),
                    [
                        ['specificSoundPlayback 6:2', { s0: 'zombie/hurt1', p0: '2', v0: '1' }],
                        ['soundPlayback 3:0', { s0: 'zombie/hurt1', p0: '2', v0: '1' }],
                    ]
                );
            });

            test('a sound with no sound files, as a custom Dataset can add, offers no playback', () => {
                const text = 'A:\n  Skills:\n  - sound{s=custom.ding}\n';
                const lenses = readNodes(text, skill, uri).marks.filter(({ command }) => command);

                assert.deepStrictEqual(lenses, []);
            });
        });
    });
});
