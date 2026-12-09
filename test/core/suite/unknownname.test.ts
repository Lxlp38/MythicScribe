import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { URI } from 'vscode-uri';

import { onDidPutInUse, readAndUseDatasets } from '../../../src/core/datasets/datasetLoader';
import { getNodeFileType } from '../../../src/core/fileType';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import { type CustomDataset, setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';

const skillsFile = 'file:///w/MythicMobs/Skills/a.yml';
const mobsFile = 'file:///w/MythicMobs/Mobs/a.yml';

// The Check `unknown-name`, on the Datasets that the extension ships, loaded as activate() loads
// them, and a store of plain text, as the extension's.
suite('unknown-name', () => {
    let storage: string;
    let customDatasets: CustomDataset[];
    let store: NodeStore;

    suiteSetup(async function () {
        this.timeout(60000);
        storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        customDatasets = [];
        setSettings(
            defaultSettings({
                customDatasets: () => Promise.resolve(customDatasets),
                checkLevel: () => 'warning',
            })
        );
        await readAndUseDatasets(nodeDatasetHost(storage));
    });
    suiteTeardown(() => {
        setSettings(defaultSettings());
        fs.rmSync(storage, { recursive: true });
    });
    setup(() => {
        store = new NodeStore();
    });

    /** The `unknown-name` Findings of a text, each as the text at its range and its message. */
    function unknownNames(text: string, uri = skillsFile): { name: string; message: string }[] {
        const fileType = getNodeFileType(uri);
        assert.ok(fileType, `${uri} is no file of Nodes`);
        store.replaceDocument(uri, fileType, text);
        const rows = text.split('\n');
        return store
            .findingsOf(uri)
            .filter(({ check }) => check === 'unknown-name')
            .map(({ range: { start, end }, message }) => {
                assert.strictEqual(start.line, end.line, 'a name spans one row');
                return {
                    name: rows[start.line].substring(start.character, end.character),
                    message,
                };
            });
    }

    /** The names of the `unknown-name` Findings of a text. */
    function names(text: string, uri = skillsFile): string[] {
        return unknownNames(text, uri).map(({ name }) => name);
    }

    test('a mechanic that no Dataset knows is one, and its message suggests the near name', () => {
        const found = unknownNames(['a:', '  Skills:', '  - damge{a=1} @self'].join('\n'));

        assert.strictEqual(found.length, 1);
        assert.strictEqual(found[0].name, 'damge');
        assert.match(found[0].message, /^Unknown mechanic `damge`\. Did you mean `damage`\?/);
        assert.match(found[0].message, /Custom dataset/);
        assert.match(found[0].message, /"off"/);
        assert.match(found[0].message, /`# mythicscribe-disable-next-line unknown-name`/);
    });

    test('the line comment silences it', () => {
        const text = [
            'a:',
            '  Skills:',
            '  # mythicscribe-disable-next-line unknown-name',
            '  - damge{a=1}',
            '  - damge{a=1}',
        ].join('\n');

        assert.deepStrictEqual(
            unknownNames(text).map(({ name }) => name),
            ['damge']
        );
        assert.strictEqual(store.findingsOf(skillsFile)[0].range.start.line, 4);
    });

    test('a name with no near known name suggests none', () => {
        const found = unknownNames(['a:', '  Skills:', '  - zzzqqqxxx{a=1}'].join('\n'));

        assert.strictEqual(found.length, 1);
        assert.match(found[0].message, /^Unknown mechanic `zzzqqqxxx`\. If the name is right/);
    });

    test('unknown targeters, triggers, conditions and inline conditions are found', () => {
        const text = [
            'a:',
            '  Skills:',
            '  - damage{a=1} @Slef ~onFoo:1 ?incombatt ?!incombat',
            '  Conditions:',
            '  - incombatt true',
            '  - incombat true',
        ].join('\n');

        const found = unknownNames(text);
        assert.deepStrictEqual(
            found.map(({ name }) => name),
            ['Slef', 'onFoo', 'incombatt', 'incombatt']
        );
        assert.deepStrictEqual(
            found.map(({ message }) => message.split('.')[0]),
            [
                'Unknown targeter `Slef`',
                'Unknown trigger `onFoo`',
                'Unknown inline condition `incombatt`',
                'Unknown condition `incombatt`',
            ]
        );
    });

    test('names in the lists of a value are found', () => {
        const text = [
            'a:',
            '  Skills:',
            '  - skill{conditions=[ - incombatt true ]} @self',
            '  - aura{onTick=[',
            '      - damge{a=1} @Slef',
            '    ]} @self',
        ].join('\n');

        assert.deepStrictEqual(names(text), ['incombatt', 'damge', 'Slef']);
    });

    test('the priority before an AI goal or AI target is no name', () => {
        const text = [
            'a:',
            '  Type: ZOMBIE',
            '  AIGoalSelectors:',
            '  - 0 clear',
            '  - 1 meleeattack',
            '  - 2 zzzqqqxxx',
            '  - randomstroll',
            '  AITargetSelectors:',
            '  - 0 clear',
            '  - 1 players',
        ].join('\n');

        assert.deepStrictEqual(names(text, mobsFile), ['zzzqqqxxx']);
    });

    test('a list in the value of a known attribute that holds no Mechanic lines reports nothing', () => {
        const text = [
            'a:',
            '  Conditions:',
            '  - blockType{types=[ - STONE ]} true',
            '  Skills:',
            '  - rally{types=[',
            '      - SomeMob',
            '    ]} @self',
        ].join('\n');

        assert.deepStrictEqual(names(text), []);
    });

    test('a list in the value of an attribute that no Dataset knows holds mechanics', () => {
        const text = [
            'a:',
            '  Skills:',
            '  - damage{foo=[ - damge{a=1} ]} @self',
            '  - zzzqqqxxx{bar=[ - damge ]} @self',
        ].join('\n');

        assert.deepStrictEqual(names(text), ['damge', 'zzzqqqxxx', 'damge']);
    });

    test('skill:Name, Shared names and words with a placeholder are not reported', () => {
        const text = [
            'a:',
            '  Skills:',
            '  - skill:AnyName @self',
            '  - disguise{} @Owner',
            '  - <skill.mechanic>{a=1} @<caster.var.targeter> ~on<skill.trigger> ?<skill.x>',
            '  Conditions:',
            '  - ischarged true',
        ].join('\n');

        assert.deepStrictEqual(names(text), []);
    });

    test('names that an Enum gives are not reported', () => {
        const text = [
            'a:',
            '  Id: apple',
            '  Consumable:',
            '    ConsumeEffects:',
            '    - speed{d=20}',
            '    - zzzqqqxxx{d=20}',
        ].join('\n');

        assert.deepStrictEqual(names(text, 'file:///w/MythicMobs/Items/a.yml'), ['zzzqqqxxx']);
    });

    test('a reload of the Datasets with a Custom dataset that has the name takes the Finding away', async function () {
        this.timeout(120000);
        const text = ['a:', '  Skills:', '  - mycustomthing{a=1} @self'].join('\n');
        assert.deepStrictEqual(names(text), ['mycustomthing']);

        const file = path.join(storage, 'mechanics.json');
        fs.writeFileSync(
            file,
            JSON.stringify({
                version: 2,
                data: [
                    {
                        plugin: 'Mine',
                        class: 'MyCustomThing',
                        name: ['mycustomthing'],
                        description: '',
                        link: '',
                    },
                ],
            })
        );
        customDatasets = [
            { elementType: 'Mechanic', source: 'File', pathOrUrl: URI.file(file).toString() },
        ];
        // As the extension does: the store reads its documents again for a new set of Datasets.
        const stopReadingAgain = onDidPutInUse(() => store.readAllAgain(getNodeFileType));
        try {
            assert.ok(await readAndUseDatasets(nodeDatasetHost(storage)));
            assert.deepStrictEqual(
                store.findingsOf(skillsFile).filter(({ check }) => check === 'unknown-name'),
                []
            );
        } finally {
            stopReadingAgain();
            customDatasets = [];
            await readAndUseDatasets(nodeDatasetHost(storage));
        }
    });
});
