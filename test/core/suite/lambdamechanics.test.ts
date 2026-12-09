import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { URI } from 'vscode-uri';

import { onDidPutInUse, readAndUseDatasets } from '../../../src/core/datasets/datasetLoader';
import {
    ScribeMechanicHandler,
    setLambdaMechanics,
} from '../../../src/core/datasets/ScribeMechanic';
import { mobVariables } from '../../../src/core/datasets/schemaDatasets';
import { getNodeFileType } from '../../../src/core/fileType';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import { getMobVariables } from '../../../src/core/schemas/actions/getMobVariables';
import { type CustomDataset, setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';

const skills = 'file:///w/MythicMobs/Skills/lambda.yml';
/** A metaskill that says it is a mechanic, with one parameter. */
const fireStrike = [
    '# @mechanic',
    '# Strikes with fire.',
    '# @param {number} power How hard',
    'FireStrike:',
    '  Skills:',
    '  - damage{amount=<skill.power>}',
    '',
].join('\n');

// The Datasets that the extension ships, loaded as activate() loads them, and a store of plain
// text, as the extension's.
suite('Lambda Mechanics and a new set of Datasets', () => {
    let storage: string;
    let customDatasets: CustomDataset[];
    let store: NodeStore;
    let stopReadingAgain: () => void;

    /** Loads a new set of Datasets, as adding or removing a Custom dataset does. */
    async function reload(): Promise<void> {
        assert.ok(await readAndUseDatasets(nodeDatasetHost(storage)), 'a later load replaced it');
    }

    /** The mechanics in use. */
    function mechanics() {
        return ScribeMechanicHandler.registry.mechanic;
    }

    /** Reads a document into the store with the file type that its path has now. */
    function read(uri: string, text: string): void {
        const fileType = getNodeFileType(uri);
        assert.ok(fileType, `${uri} is no file of Nodes`);
        store.replaceDocument(uri, fileType, text);
    }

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
        mobVariables.value = (context) => getMobVariables(context, store);
        await reload();
    });

    suiteTeardown(async function () {
        this.timeout(60000);
        customDatasets = [];
        await reload();
        setSettings(defaultSettings());
        setLambdaMechanics(new NodeStore());
        fs.rmSync(storage, { recursive: true });
    });

    // As the extension does: the registry of mechanics pulls the Lambda Mechanics from the store,
    // which reads its documents again when a new set of Datasets is put in use.
    setup(() => {
        store = new NodeStore();
        setLambdaMechanics(store);
        stopReadingAgain = onDidPutInUse(() => store.readAllAgain(getNodeFileType));
    });

    teardown(async function () {
        this.timeout(60000);
        stopReadingAgain();
        if (customDatasets.length > 0) {
            customDatasets = [];
            await reload();
        }
    });

    /** Adds a Custom dataset of the Enum `material` with one more value. */
    function addCustomMaterial(value: string): void {
        const file = path.join(storage, 'material.json');
        fs.writeFileSync(
            file,
            JSON.stringify({ version: 2, data: { [value]: { description: '' } } })
        );
        customDatasets = [
            { elementType: 'Enum', source: 'File', pathOrUrl: URI.file(file).toString() },
        ];
    }

    test('a metaskill with an @mechanic comment is a mechanic', () => {
        read(skills, fireStrike);

        const mechanic = mechanics().getMechanicByName('skill:FireStrike');
        assert.strictEqual(mechanic?.description, 'Strikes with fire.');
        assert.deepStrictEqual(
            mechanic.getMyAttributes().map(({ name }) => name[0]),
            ['power']
        );
    });

    test('it stays a mechanic, of the new registry, when a new set of Datasets is in use (B5)', async function () {
        this.timeout(60000);
        read(skills, fireStrike);

        addCustomMaterial('CUSTOMSTONE');
        await reload();

        const mechanic = mechanics().getMechanicByName('skill:FireStrike');
        assert.ok(mechanic, 'the Lambda Mechanic is lost');
        assert.strictEqual(mechanic.registry, mechanics());
        assert.ok(mechanics().getMechanics().includes(mechanic), 'the registry does not list it');
    });

    test('one that extends a registry that does not exist stops no new set of Datasets', async function () {
        this.timeout(60000);
        const broken = 'file:///w/MythicMobs/Skills/broken.yml';
        read(broken, '# @mechanic\n# @extend nosuch:Foo\nBroken:\n  Skills:\n  - delay 1\n');
        read(skills, fireStrike);

        await reload();

        assert.deepStrictEqual(
            mechanics()
                .getMechanicByName('skill:Broken')
                ?.getAttributes()
                .map(({ name }) => name[0]),
            []
        );
        assert.deepStrictEqual(
            mechanics()
                .getMechanicByName('skill:FireStrike')
                ?.getMyAttributes()
                .map(({ name }) => name[0]),
            ['power']
        );
    });

    test('forgetting the document takes it away', () => {
        read(skills, fireStrike);
        store.forgetDocument(skills);

        assert.strictEqual(mechanics().getMechanicByName('skill:FireStrike'), undefined);
    });

    test('a new set of Datasets reads the store again: its Links use the Built-in names of the set', async function () {
        this.timeout(60000);
        const mobs = 'file:///w/MythicMobs/Mobs/rider.yml';
        read(mobs, 'Rider:\n  Variables:\n    # @item\n    drop: CUSTOMSTONE\n');
        const warnings = () => store.findingsOf(mobs).map(({ message }) => message);
        assert.deepStrictEqual(warnings(), ['Unresolved item at Rider -> CUSTOMSTONE']);

        addCustomMaterial('CUSTOMSTONE');
        await reload();

        assert.deepStrictEqual(warnings(), []);
    });
});
