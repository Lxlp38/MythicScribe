import * as assert from 'assert';

import * as sinon from 'sinon';
import * as vscode from 'vscode';

import { ScribeMechanicHandler } from '../../../src/common/datasets/ScribeMechanic';
import { getScribeEnumHandler } from '../../../src/common/datasets/ScribeEnum';
import type { AbstractScribeEnum } from '../../../src/common/datasets/ScribeEnum';
import { readNodes } from '../../../src/common/mythicnodes/readNodes';
import { mobType, nodeFileType } from '../nodeFileType';

const description = '';

const uri = vscode.Uri.parse('untitled:read.yml');

/** The places of a range, as `<line>:<character>`. */
function at(range: vscode.Range): string {
    return `${range.start.line}:${range.start.character}`;
}

// The reader takes plain text: no document, no editor, no scan of the workspace.
suite('Reading Nodes', () => {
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

        assert.deepStrictEqual(zed.linkPlaces, []);
        assert.deepStrictEqual(
            rider.linkPlaces.map(({ link, range }) => `${link.kind} ${link.name} ${at(range)}`),
            ['option Zed 3:9']
        );
        assert.deepStrictEqual(rider.links.mob?.get('Zed')?.map(at), ['3:9']);
        assert.deepStrictEqual(rider.templates.get('Zed')?.map(at), ['4:12']);
    });

    test('a Link in a comment above a later Node is on its own line (B8)', () => {
        const text = 'A:\n  Health: 1\n# @mob: Zed\nB:\n  Health: 1\n';
        const [a, b] = readNodes(text, mobType, uri).nodes;

        assert.deepStrictEqual(a.linkPlaces, []);
        assert.deepStrictEqual(b.links.mob?.get('Zed')?.map(at), ['2:8']);
    });

    test('a template named twice is a finding on its own line, in any Node (B9)', () => {
        const stat = nodeFileType('stat', {
            ParentStats: { type: 'list', of: 'stat', description },
        });
        const text = 'A:\n  Type: STATIC\nB:\n  ParentStats:\n  - P\n  - P\n';
        const { findings } = readNodes(text, stat, uri);

        assert.deepStrictEqual(
            findings.map(({ message, range }) => `${message} ${at(range)}`),
            ['Duplicate template P found in stat B 5:4']
        );
    });

    test('a type of a random spawn named twice is a finding on its own line', () => {
        const spawn = nodeFileType('randomspawn', {
            Types: { type: 'list', of: 'mob', description },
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
                const sounds = new Map([['entity.zombie.hurt', { sounds: ['zombie/hurt1'] }]]);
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
        });
    });
});
