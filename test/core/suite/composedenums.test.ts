import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
    addComposedEnums,
    type ComposedEnumFile,
    setNodesInFiles,
} from '../../../src/core/datasets/composedEnums';
import { readAndUseDatasets } from '../../../src/core/datasets/datasetLoader';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import type { SchemaDataset } from '../../../src/core/datasets/types/Schema';
import { completionsAt } from '../../../src/core/completions';
import { type FileTypeInfo, getNodeFileType } from '../../../src/core/fileType';
import { findLinks, isNamed } from '../../../src/core/links';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import { setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';
import { nodeFileType } from '../nodeFileType';

const description = '';

/** A document at the path below the folder of the plugins. */
function fileAt(place: string): string {
    return `file:///w/${place}`;
}

/** A file type of the key with only the Schema given, as a Dataset could add one. */
function testFileType(key: string, data: SchemaDataset): FileTypeInfo {
    return {
        ...nodeFileType('mob', data),
        key,
        kind: undefined,
        triggerTypes: new Map(),
    };
}

// The Composed Enums of the Datasets that the extension ships, loaded as activate() loads them,
// and a store of plain text, as the extension's.
suite('Composed Enums', () => {
    let storage: string;
    let store: NodeStore;

    suiteSetup(async function () {
        this.timeout(60000);
        storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        setSettings(defaultSettings());
        await readAndUseDatasets(nodeDatasetHost(storage));
    });
    suiteTeardown(async function () {
        this.timeout(60000);
        setNodesInFiles(new NodeStore());
        // Leaves the shipped Composed Enums in use for the next suite, as a test adds parts.
        await readAndUseDatasets(nodeDatasetHost(storage));
        fs.rmSync(storage, { recursive: true });
    });
    setup(() => {
        store = new NodeStore();
        setNodesInFiles(store);
    });

    /** Writes a document at the path into the store, with the file type of its path. */
    function write(place: string, text: string): void {
        const uri = fileAt(place);
        store.replaceDocument(uri, getNodeFileType(uri)!, text);
    }

    function values(name: string): string[] {
        return [...getScribeEnumHandler().getEnum(name)!.getDataset().keys()];
    }

    test('every Enum that the code composed before comes from the data, with `drop`', () => {
        const composedBefore = [
            ...['mechaniclist', 'targeterlist', 'triggerlist', 'conditionlist'],
            ...['mob', 'metaskill', 'droptable', 'stat', 'pin', 'customplaceholder'],
            ...['randomspawn', 'equipmentset', 'mythicitem', 'archetype', 'reagent', 'menu'],
            'achievement',
            ...['item', 'targeter', 'trigger', 'reagentvalue', 'spell', 'furniture'],
            ...['customblock', 'block'],
            ...['mobschema', 'itemschema', 'metaskillschema', 'droptableschema', 'statschema'],
            ...['randomspawnschema', 'placeholderschema', 'equipmentsetschema', 'reagentschema'],
            ...['menuschema', 'achievementschema'],
        ];
        const missing = [...composedBefore, 'drop', 'boolean', 'color', 'rgbcolor'].filter(
            (name) => !getScribeEnumHandler().getEnum(name)
        );
        assert.deepStrictEqual(missing, []);
    });

    suite('`nodes`', () => {
        test('the Nodes of a File type, with their descriptions', () => {
            write('MythicMobs/Mobs/a.yml', '# The first\nZed:\n  Health: 1\nYan:\n  Health: 2\n');
            write('MythicMobs/placeholders.yml', 'greeting:\n  Value: hi\n');
            assert.deepStrictEqual(values('mob'), ['Zed', 'Yan']);
            assert.strictEqual(
                getScribeEnumHandler().getEnum('mob')!.getDataset().get('Zed')?.description?.trim(),
                'The first'
            );
            assert.deepStrictEqual(values('customplaceholder'), ['greeting']);
        });

        test('`achievement` holds the achievement Nodes', () => {
            write('MythicMobs/Achievements/a.yml', 'FirstKill:\n  Display: Kill one\n');
            assert.deepStrictEqual(values('achievement'), ['FirstKill']);
        });

        test('only those whose option has the value, through templates, two that are templates of each other included', () => {
            write(
                'MythicMobs/Items/a.yml',
                [
                    'Chair:\n  Type: FURNITURE',
                    'Seat:\n  Template: Chair',
                    'Ore:\n  Type: block',
                    'Sword:\n  Id: DIAMOND_SWORD',
                    'A:\n  Template: B',
                    'B:\n  Template: A',
                ].join('\n')
            );
            assert.deepStrictEqual(values('furniture'), ['Chair', 'Seat']);
            assert.deepStrictEqual(values('customblock'), ['Ore']);
            assert.deepStrictEqual(values('mythicitem'), [
                'Chair',
                'Seat',
                'Ore',
                'Sword',
                'A',
                'B',
            ]);
        });

        test('`spell` follows `Spell: true` through a template', () => {
            // A metaskill File type whose `Template` names its templates: no shipped one has one.
            const skills = nodeFileType('metaskill', {
                Template: { type: 'csv', of: 'metaskill', template: true, description },
                Spell: { type: 'boolean', description },
            });
            store.replaceDocument(
                fileAt('MythicMobs/Skills/a.yml'),
                skills,
                'Base:\n  Spell: true\nFire:\n  Template: Base\nWalk:\n  Spell: false\n'
            );
            assert.deepStrictEqual(values('spell'), ['Base', 'Fire']);
        });

        test('a quoted value of the option is the value without its quotes', () => {
            write(
                'MythicMobs/Items/a.yml',
                [
                    'Chair:\n  Type: "FURNITURE"',
                    "Stool:\n  Type: 'FURNITURE'",
                    'Ore:\n  Type: "BLOCK"',
                    'Odd:\n  Type: "FURNITURE',
                ].join('\n')
            );
            assert.deepStrictEqual(values('furniture'), ['Chair', 'Stool']);
            assert.deepStrictEqual(values('customblock'), ['Ore']);
            store.replaceDocument(
                fileAt('MythicMobs/Skills/a.yml'),
                nodeFileType('metaskill', { Spell: { type: 'boolean', description } }),
                'Fire:\n  Spell: "true"\nIce:\n  Spell: \'true\'\nWalk:\n  Spell: "false"\n'
            );
            assert.deepStrictEqual(values('spell'), ['Fire', 'Ice']);
        });
    });

    test('`enum`: the values of another Enum, Composed Enums included', () => {
        write('MythicMobs/Items/a.yml', 'Sword:\n  Id: DIAMOND_SWORD\nOre:\n  Type: BLOCK\n');
        const item = values('item');
        assert.deepStrictEqual(item.slice(0, 2), ['Sword', 'Ore']);
        assert.ok(item.includes('DIAMOND'));
        const block = values('block');
        assert.deepStrictEqual(block[0], 'Ore');
        assert.ok(block.includes('STONE'));
        assert.ok(!block.includes('Sword'));
    });

    test('`objects`: every name of every Mechanic of an Object type, after the prefix', () => {
        assert.ok(values('mechaniclist').includes('damage'));
        assert.ok(values('targeterlist').includes('self'));
        assert.ok(values('targeter').includes('@self'));
        assert.ok(!values('targeter').includes('self'));
        assert.ok(values('trigger').includes('~onDamaged'));
        assert.ok(values('conditionlist').includes('incombat'));
    });

    test('`options`: the top-level options of a Schema', () => {
        const options = values('mobschema');
        assert.ok(options.includes('Health'));
        assert.ok(options.includes('Skills'));
        assert.ok(!options.includes('Helmet'));
    });

    test('`values`: the values written out, Ranges too, after the stats of `reagentvalue`', () => {
        write('MythicMobs/stats.yml', 'Strength:\n  Display: Str\n');
        assert.deepStrictEqual(values('reagentvalue'), [
            'stat.Strength',
            ...['0.00', '1.00', '2.00', '3.00', '4.00', '5.00'],
        ]);
    });

    test('a Composed Enum that no code names completes and links, its prefix taken off', () => {
        addComposedEnums(getScribeEnumHandler(), [
            {
                name: 'Gadget',
                recipe: {
                    parts: [
                        { source: 'nodes', fileType: 'mob', prefix: 'g:' },
                        { source: 'values', values: ['none'] },
                    ],
                },
            },
        ]);
        write('MythicMobs/Mobs/a.yml', 'Zed:\n  Health: 1\n');
        const gadgets = testFileType('gadgets', {
            Gadget: { type: 'enum', enum: 'gadget', description },
        });

        const text = 'a:\n  Gadget: ';
        const labels = (completionsAt(text, text.length, gadgets, undefined) ?? []).map(
            ({ label }) => label
        );
        assert.deepStrictEqual(labels.sort(), ['g:Zed', 'none']);

        const links = findLinks('a:\n  Gadget: g:Zed\nb:\n  Gadget: none\n', gadgets);
        assert.deepStrictEqual(
            links.map(({ nodeKinds, name }) => `${nodeKinds.join('|')} ${name}`),
            ['mob Zed']
        );
    });

    /**
     * The Links of each value, written in an option whose Enum is the one named, as
     * `<word> <kinds> <name> named|missing`.
     */
    function linksOfEnum(identifier: string, ...values: string[]): string[] {
        const type = testFileType('gadgets', {
            Gadget: { type: 'enum', enum: identifier, description },
        });
        const text = values.map((value, index) => `n${index}:\n  Gadget: ${value}\n`).join('');
        return findLinks(text, type).map((link) => {
            const named = isNamed(link, store) ? 'named' : 'missing';
            return `${link.fromEnum?.word} ${link.nodeKinds.join('|')} ${link.name} ${named}`;
        });
    }

    test('an Enum named twice, after two prefixes, gives a Link after each', () => {
        addComposedEnums(getScribeEnumHandler(), [
            {
                name: 'Twice',
                recipe: {
                    parts: [
                        { source: 'enum', enum: 'mob', prefix: 'a:' },
                        { source: 'enum', enum: 'mob', prefix: 'b:' },
                    ],
                },
            },
        ]);
        write('MythicMobs/Mobs/a.yml', 'Zed:\n  Health: 1\n');

        assert.deepStrictEqual(linksOfEnum('twice', 'a:Zed', 'b:Zed', 'a:Nope', 'b:Nope'), [
            'a:Zed mob Zed named',
            'b:Zed mob Zed named',
            'a:Nope mob Nope missing',
            'b:Nope mob Nope missing',
        ]);
    });

    test('two Composed Enums that name each other give their Links, and end', () => {
        addComposedEnums(getScribeEnumHandler(), [
            {
                name: 'Ping',
                recipe: {
                    parts: [
                        { source: 'nodes', fileType: 'mob', prefix: 'p:' },
                        { source: 'enum', enum: 'pong' },
                    ],
                },
            },
            {
                name: 'Pong',
                recipe: {
                    parts: [
                        { source: 'nodes', fileType: 'metaskill' },
                        { source: 'enum', enum: 'ping', prefix: 'x:' },
                    ],
                },
            },
        ]);
        write('MythicMobs/Mobs/a.yml', 'Zed:\n  Health: 1\n');
        write('MythicMobs/Skills/a.yml', 'Fire:\n  Skills: []\n');

        assert.deepStrictEqual(linksOfEnum('ping', 'p:Zed', 'Fire', 'p:Nope'), [
            'p:Zed mob Zed named',
            'Fire metaskill Fire named',
            'p:Nope mob Nope missing',
        ]);
        assert.deepStrictEqual(linksOfEnum('pong', 'Fire', 'x:p:Zed', 'x:p:Nope'), [
            'Fire metaskill Fire named',
            'x:p:Zed mob Zed named',
            'x:p:Nope mob Nope missing',
        ]);
    });

    test('Enums that each name the next twice give their Links without reading each path', function () {
        // Read path by path, the 25 Enums would take 2^25 paths to the Nodes.
        this.timeout(1000);
        const depth = 25;
        const chain = Array.from({ length: depth }, (_, index): ComposedEnumFile => ({
            name: `Chain${index}`,
            recipe: {
                parts: [
                    { source: 'enum', enum: `chain${index + 1}` },
                    { source: 'enum', enum: `chain${index + 1}` },
                ],
            },
        }));
        addComposedEnums(getScribeEnumHandler(), [
            ...chain,
            { name: `Chain${depth}`, recipe: { parts: [{ source: 'nodes', fileType: 'mob' }] } },
        ]);
        write('MythicMobs/Mobs/a.yml', 'Zed:\n  Health: 1\n');

        assert.deepStrictEqual(linksOfEnum('chain0', 'Zed', 'Nope'), [
            'Zed mob Zed named',
            'Nope mob Nope missing',
        ]);
    });

    test("a Custom dataset's parts add to a built-in Composed Enum", () => {
        write('MythicMobs/Items/a.yml', 'Sword:\n  Id: DIAMOND_SWORD\n');
        addComposedEnums(getScribeEnumHandler(), [
            { name: 'item', recipe: { parts: [{ source: 'values', values: ['ADDON_GEM'] }] } },
        ]);
        const item = values('item');
        assert.strictEqual(item[0], 'Sword');
        assert.ok(item.includes('DIAMOND'));
        assert.strictEqual(item[item.length - 1], 'ADDON_GEM');
    });

    test('a plain Enum named after a kind of Node draws from no Nodes', () => {
        const handler = getScribeEnumHandler();
        handler.enums.delete('enchantment');
        handler.addEnum('enchantment', '', { SHARPNESS: { description } });
        store.replaceDocument(
            'untitled:t.yml',
            nodeFileType('enchantment'),
            'Zing:\n  Enchantment: x\n'
        );
        const gadgets = testFileType('gadgets', {
            Enchantment: { type: 'enum', enum: 'enchantment', description },
        });

        const links = findLinks('a:\n  Enchantment: Zing\n', gadgets);
        assert.deepStrictEqual(links, []);
    });
});
