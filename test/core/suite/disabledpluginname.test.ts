import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { URI } from 'vscode-uri';

import { onDidPutInUse, readAndUseDatasets } from '../../../src/core/datasets/datasetLoader';
import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { getNodeFileType } from '../../../src/core/fileType';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import type { Check, CheckLevel } from '../../../src/core/packageData';
import { type CustomDataset, setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';

const skillsFile = 'file:///w/MythicMobs/Skills/a.yml';

// The Check `disabled-plugin-name`, on the Datasets that the extension ships, loaded as activate()
// loads them with ModelEngine and MythicEnchants disabled, and a store of plain text, as the
// extension's.
suite('disabled-plugin-name', () => {
    let storage: string;
    let disabled: Set<string>;
    let levels: Partial<Record<Check, CheckLevel>>;
    let customDatasets: CustomDataset[];
    let store: NodeStore;

    suiteSetup(async function () {
        this.timeout(60000);
        storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        disabled = new Set(['ModelEngine', 'MythicEnchants']);
        customDatasets = [];
        setSettings(
            defaultSettings({
                customDatasets: () => Promise.resolve(customDatasets),
                isPluginEnabled: (plugin) => plugin === undefined || !disabled.has(plugin),
                checkLevel: (check) => levels[check] ?? 'off',
            })
        );
        await readAndUseDatasets(nodeDatasetHost(storage));
    });
    suiteTeardown(async function () {
        this.timeout(60000);
        setSettings(defaultSettings());
        await readAndUseDatasets(nodeDatasetHost(storage));
        fs.rmSync(storage, { recursive: true });
    });
    setup(() => {
        levels = { 'unknown-name': 'warning', 'disabled-plugin-name': 'warning' };
        store = new NodeStore();
    });

    /** The Findings of a text in a metaskill file, each as `<check> <text at its range>: <message>`. */
    function findings(text: string): string[] {
        store.replaceDocument(skillsFile, getNodeFileType(skillsFile)!, text);
        const rows = text.split('\n');
        return store
            .findingsOf(skillsFile)
            .map(
                ({ check, range: { start, end }, message }) =>
                    `${check} ${rows[start.line].substring(start.character, end.character)}: ${message}`
            );
    }

    const modelLine = ['a:', '  Skills:', '  - model{m=x} @self'].join('\n');

    test('a mechanic of a disabled plugin is a disabled-plugin-name that names the plugin, and no unknown-name', () => {
        assert.deepStrictEqual(findings(modelLine), [
            'disabled-plugin-name model: `model` is a mechanic of ModelEngine, which is disabled in `MythicScribe.enabledPlugins`.',
        ]);
    });

    test('with disabled-plugin-name off and unknown-name on, it is no Finding', () => {
        levels = { 'unknown-name': 'warning', 'disabled-plugin-name': 'off' };

        assert.deepStrictEqual(findings(modelLine), []);
    });

    test('a name of several disabled plugins names them all', () => {
        const text = ['a:', '  Skills:', '  - enchant{} @self'].join('\n');

        assert.deepStrictEqual(findings(text), [
            'disabled-plugin-name enchant: `enchant` is a mechanic of ModelEngine and MythicEnchants, which are disabled in `MythicScribe.enabledPlugins`.',
        ]);
    });

    test('a Shared name whose other plugin is enabled is not reported', () => {
        // `disguise`: ModelEngine and MythicMobs; `@Owner`: MythicEnchants and MythicMobs.
        const text = ['a:', '  Skills:', '  - disguise{} @Owner', '  - undisguise @Mount'].join(
            '\n'
        );

        assert.deepStrictEqual(findings(text), []);
    });

    test('a Custom dataset with a nameless mechanic of a disabled plugin is left out, and a document with an unknown mechanic is still read', async function () {
        this.timeout(60000);
        const file = path.join(storage, 'disabled.json');
        fs.writeFileSync(
            file,
            JSON.stringify({
                version: 2,
                data: [
                    { plugin: 'ModelEngine', class: 'Broken', attributes: [] },
                    { plugin: 'ModelEngine', class: 'Kept', name: ['zzzkept'], attributes: [] },
                ],
            })
        );
        customDatasets = [
            { elementType: 'Mechanic', source: 'File', pathOrUrl: URI.file(file).toString() },
        ];
        try {
            assert.ok(await readAndUseDatasets(nodeDatasetHost(storage)));

            const text = ['a:', '  Skills:', '  - zzzkept @self', '  - zzzqqqxxx @self'].join('\n');
            assert.deepStrictEqual(
                findings(text).map((finding) => finding.split(':')[0]),
                ['unknown-name zzzkept', 'unknown-name zzzqqqxxx']
            );
        } finally {
            customDatasets = [];
            await readAndUseDatasets(nodeDatasetHost(storage));
        }
    });

    test('with every plugin enabled, nothing is kept, and a reload takes the Finding away', async function () {
        this.timeout(60000);
        const text = ['a:', '  Skills:', '  - model{m=x} @self', '  - zzzqqqxxx @self'].join('\n');
        assert.deepStrictEqual(
            findings(text).map((finding) => finding.split(':')[0]),
            ['disabled-plugin-name model', 'unknown-name zzzqqqxxx']
        );

        disabled = new Set();
        // As the extension does: the store reads its documents again for a new set of Datasets.
        const stopReadingAgain = onDidPutInUse(() => store.readAllAgain(getNodeFileType));
        try {
            assert.ok(await readAndUseDatasets(nodeDatasetHost(storage)));
            assert.deepStrictEqual(
                store.findingsOf(skillsFile).map(({ check }) => check),
                ['unknown-name']
            );
            for (const registry of Object.values(ScribeMechanicHandler.registry)) {
                for (const name of ['model', 'enchant', 'zzzqqqxxx']) {
                    assert.deepStrictEqual(registry.disabledPluginsOf(name), []);
                }
            }
        } finally {
            stopReadingAgain();
            disabled = new Set(['ModelEngine', 'MythicEnchants']);
            await readAndUseDatasets(nodeDatasetHost(storage));
        }
    });
});
