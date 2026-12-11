import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { URI } from 'vscode-uri';

import { isConditionAction } from '../../../src/core/datasets/conditionActions';
import { readAndUseDatasets } from '../../../src/core/datasets/datasetLoader';
import {
    CONDITION_ACTIONS_DATASET,
    META_DATASETS,
} from '../../../src/core/datasets/publishedDatasets';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { type CoreLogger, setLogger } from '../../../src/core/log';
import { type CustomDataset, setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';
import { shippedDatasets } from '../shippedDatasets';

/** A Mechanic of a Custom dataset, with the empty values of what it does not say. */
function mechanic(name: string, plugin = 'MythicMobs', description = '') {
    return { plugin, class: name, name: [name], description, link: '', attributes: [] };
}

/** A Custom dataset file in the Dataset shape. */
function inShape(datasets: Record<string, unknown>, shape: unknown = 3) {
    return { shape, datasets };
}

/** The names of the values of the Enum in use of this name, in order: none without the Enum. */
function enumKeys(name: string): string[] | undefined {
    const found = getScribeEnumHandler().getEnum(name);
    return found && [...found.getDataset().keys()];
}

const nothing = () => undefined;
const quiet: CoreLogger = {
    trace: nothing,
    debug: nothing,
    info: nothing,
    warn: nothing,
    error: nothing,
};

// Custom datasets written as the Published datasets are, `{ "shape": 3, "datasets": { … } }`, read
// by the loader on top of the Datasets that the extension ships.
suite('Custom datasets in the Dataset shape', () => {
    let folder: string;
    let customDatasets: CustomDataset[];
    let disabled: Set<string>;
    let warnings: string[];
    let errors: string[];
    /** The Minecraft versions that the shipped Datasets have, the one in use first. */
    let versions: string[];

    suiteSetup(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        versions = shippedDatasets().list<string>(META_DATASETS.minecraftVersions);
        setSettings(
            defaultSettings({
                customDatasets: () => Promise.resolve(customDatasets),
                isPluginEnabled: (plugin) => plugin === undefined || !disabled.has(plugin),
            })
        );
    });

    suiteTeardown(async function () {
        this.timeout(60000);
        setLogger(quiet);
        setSettings(defaultSettings());
        await readAndUseDatasets(nodeDatasetHost(folder));
        fs.rmSync(folder, { recursive: true });
    });

    setup(() => {
        customDatasets = [];
        disabled = new Set();
        warnings = [];
        errors = [];
        setLogger({
            ...quiet,
            warn: (message) => warnings.push(message),
            error: (error, message) => errors.push(`${message}: ${String(error)}`),
        });
    });

    teardown(() => setLogger(quiet));

    /** Writes a file in the test's folder, and gives its URI. */
    function write(name: string, content: unknown): string {
        const file = path.join(folder, name);
        fs.writeFileSync(file, JSON.stringify(content));
        return URI.file(file).toString();
    }

    /** Loads the shipped Datasets with these Custom datasets, as the extension does. */
    async function load(...entries: CustomDataset[]) {
        customDatasets = entries;
        assert.ok(await readAndUseDatasets(nodeDatasetHost(folder)));
    }

    /** An entry of the setting without `elementType`, which is read by its content. */
    function entryOf(name: string, content: unknown): CustomDataset {
        return { source: 'File', pathOrUrl: write(name, content) };
    }

    test('a file with a Mechanic, an aura component, a versionless Enum and an Enum of one Minecraft version loads them all', async function () {
        this.timeout(60000);
        await load(
            entryOf(
                'all.json',
                inShape({
                    'mechanics/Custom.json': [mechanic('zzzmechanic')],
                    'auracomponents/Custom.json': [mechanic('zzzaura')],
                    'mythic/zzzversionless.json': { ONE: { description: '' } },
                    [`versions/${versions[0]}/paper/zzzversioned.json`]: {
                        TWO: { description: '' },
                    },
                })
            )
        );

        const { registry } = ScribeMechanicHandler;
        assert.ok(registry.mechanic.getMechanicByName('zzzmechanic'));
        assert.ok(registry.auracomponent.getMechanicByName('zzzaura'));
        assert.deepStrictEqual(enumKeys('zzzversionless'), ['ONE']);
        assert.deepStrictEqual(enumKeys('zzzversioned'), ['TWO']);
        assert.deepStrictEqual(errors, []);
    });

    test('a Mechanic at a built-in path with a built-in name replaces it, and one at a new path is added', async function () {
        this.timeout(60000);
        const [builtInPath] = shippedDatasets().pathsIn('mechanics');
        const [builtIn] = shippedDatasets().list<{ name: string[] }>(builtInPath);
        const [name] = builtIn.name;
        await load(
            entryOf(
                'merged.json',
                inShape({
                    [builtInPath]: [mechanic(name, 'MythicMobs', 'the custom one')],
                    'mechanics/ZzzNewPlugin.json': [mechanic('zzznewpath')],
                })
            )
        );

        const { registry } = ScribeMechanicHandler;
        assert.strictEqual(
            registry.mechanic.getMechanicByName(name)?.description,
            'the custom one'
        );
        assert.ok(registry.mechanic.getMechanicByName('zzznewpath'));
        assert.deepStrictEqual(errors, []);
    });

    test('an Enum value of a built-in Enum is replaced, and the others stay', async function () {
        this.timeout(60000);
        const [builtInPath] = shippedDatasets().pathsIn('mythic');
        const builtIn = Object.keys(shippedDatasets().object(builtInPath));
        const identifier = path.basename(builtInPath, '.json');
        const [replaced] = builtIn;
        await load(
            entryOf(
                'enum.json',
                inShape({ [builtInPath]: { [replaced]: { description: 'the custom one' } } })
            )
        );

        const values = getScribeEnumHandler().getEnum(identifier)!.getDataset();
        assert.strictEqual(values.get(replaced)?.description, 'the custom one');
        for (const kept of builtIn) {
            assert.ok(values.has(kept), kept);
        }
        assert.deepStrictEqual(errors, []);
    });

    test('an Enum of a Minecraft version, Sounds included, is used with that version alone', async function () {
        this.timeout(60000);
        const [inUse, other] = versions;
        await load(
            entryOf(
                'versions.json',
                inShape({
                    [`versions/${inUse}/minecraft/sound.json`]: {
                        'zzz.custom.sound': { description: '' },
                    },
                    [`versions/${other}/minecraft/sound.json`]: {
                        'zzz.other.sound': { description: '' },
                    },
                    [`versions/${other}/paper/zzzotherversion.json`]: { ONE: { description: '' } },
                })
            )
        );

        const sounds = getScribeEnumHandler().getEnum('sound')!.getDataset();
        assert.ok(sounds.has('zzz.custom.sound'));
        assert.ok(!sounds.has('zzz.other.sound'));
        assert.strictEqual(enumKeys('zzzotherversion'), undefined);
        assert.deepStrictEqual(errors, []);
    });

    for (const shape of [2, 4]) {
        test(`a file of shape ${shape} is left out, with an error that names the file and its shape`, async function () {
            this.timeout(60000);
            await load(
                entryOf(
                    `shape${shape}.json`,
                    inShape({ 'mechanics/Custom.json': [mechanic(`zzzshape${shape}`)] }, shape)
                ),
                entryOf(
                    'beside.json',
                    inShape({ 'mechanics/Custom.json': [mechanic('zzzbeside')] })
                )
            );

            const { registry } = ScribeMechanicHandler;
            assert.strictEqual(registry.mechanic.getMechanicByName(`zzzshape${shape}`), undefined);
            assert.ok(registry.mechanic.getMechanicByName('zzzbeside'));
            assert.strictEqual(errors.length, 1, errors.join('\n'));
            assert.ok(errors[0].includes(`shape${shape}.json`), errors[0]);
            assert.ok(errors[0].includes(`shape is ${shape}`), errors[0]);
        });
    }

    test('the meta/ lists of Minecraft versions and Plugins are left out and logged, and the rest of the file loads', async function () {
        this.timeout(60000);
        await load(
            entryOf(
                'meta.json',
                inShape({
                    [META_DATASETS.minecraftVersions]: ['99.1'],
                    [META_DATASETS.plugins]: ['ZzzPlugin'],
                    'mechanics/Custom.json': [mechanic('zzzwithmeta')],
                })
            )
        );

        assert.ok(ScribeMechanicHandler.registry.mechanic.getMechanicByName('zzzwithmeta'));
        for (const leftOut of [META_DATASETS.minecraftVersions, META_DATASETS.plugins]) {
            assert.ok(
                warnings.some(
                    (warning) => warning.includes(leftOut) && warning.includes('meta.json')
                ),
                `${leftOut} in ${warnings.join('\n')}`
            );
        }
        assert.deepStrictEqual(errors, []);
    });

    test('a Dataset of a kind not read yet is logged as such, and the rest of the file loads', async function () {
        this.timeout(60000);
        const notReadYet = [
            META_DATASETS.fileTypes,
            'schemas/zzz.json',
            'composed/zzz.json',
            'placeholders/ZzzPlugin.json',
            'placeholders/metakeywords.json',
        ];
        await load(
            entryOf(
                'notyet.json',
                inShape({
                    ...Object.fromEntries(notReadYet.map((path) => [path, {}])),
                    'mechanics/Custom.json': [mechanic('zzzwithnotyet')],
                })
            )
        );

        assert.ok(ScribeMechanicHandler.registry.mechanic.getMechanicByName('zzzwithnotyet'));
        for (const path of notReadYet) {
            assert.ok(
                warnings.some((warning) => warning.includes(path) && warning.includes('not read')),
                `${path} in ${warnings.join('\n')}`
            );
        }
        assert.deepStrictEqual(errors, []);
    });

    test('a Custom mythic/conditionaction.json adds a condition action', async function () {
        this.timeout(60000);
        await load(
            entryOf(
                'conditionaction.json',
                inShape({
                    [CONDITION_ACTIONS_DATASET]: {
                        ZZZACTION: { description: '', name: ['zzzshort'] },
                    },
                })
            )
        );

        assert.ok(isConditionAction('zzzaction'));
        assert.ok(isConditionAction('zzzshort'));
        // The built-in ones stay.
        for (const builtIn of Object.keys(shippedDatasets().object(CONDITION_ACTIONS_DATASET))) {
            assert.ok(isConditionAction(builtIn), builtIn);
        }
        assert.deepStrictEqual(errors, []);
    });

    test("turning the Custom dataset's Plugin off in MythicScribe.enabledPlugins hides its Mechanics", async function () {
        this.timeout(60000);
        const entry = entryOf(
            'plugin.json',
            inShape({ 'mechanics/ZzzPlugin.json': [mechanic('zzzofplugin', 'ZzzPlugin')] })
        );
        await load(entry);
        const { mechanic: mechanics } = ScribeMechanicHandler.registry;
        assert.ok(mechanics.getMechanicByName('zzzofplugin'));

        disabled = new Set(['ZzzPlugin']);
        await load(entry);

        const { mechanic: registry } = ScribeMechanicHandler.registry;
        assert.strictEqual(registry.getMechanicByName('zzzofplugin'), undefined);
        assert.deepStrictEqual(registry.disabledPluginsOf('zzzofplugin'), ['ZzzPlugin']);
        assert.deepStrictEqual(errors, []);
    });

    test('an entry without elementType that points at a Bundle loads the files it lists, of the Dataset shape and of the old format', async function () {
        this.timeout(60000);
        write('bundled.json', inShape({ 'targeters/Custom.json': [mechanic('zzzbundled')] }));
        write('old.json', [mechanic('zzzold')]);
        write('inner.json', [{ source: 'File', pathOrUrl: './bundled.json' }]);
        await load(
            entryOf('bundle.json', [
                { source: 'File', pathOrUrl: './inner.json' },
                { elementType: 'Mechanic', source: 'File', pathOrUrl: './old.json' },
            ])
        );

        const { registry } = ScribeMechanicHandler;
        assert.ok(registry.targeter.getMechanicByName('zzzbundled'));
        assert.ok(registry.mechanic.getMechanicByName('zzzold'));
        assert.deepStrictEqual(errors, []);
    });

    test('an entry without elementType of the old format is left out, with an error that names it', async function () {
        this.timeout(60000);
        await load(entryOf('oldwithout.json', { version: 2, data: [mechanic('zzzoldwithout')] }));

        assert.strictEqual(
            ScribeMechanicHandler.registry.mechanic.getMechanicByName('zzzoldwithout'),
            undefined
        );
        assert.strictEqual(errors.length, 1, errors.join('\n'));
        assert.ok(errors[0].includes('oldwithout.json'), errors[0]);
    });

    test('a Bundle without elementType that lists itself is reported once, and the rest loads', async function () {
        this.timeout(60000);
        write('beside.json', inShape({ 'mechanics/Custom.json': [mechanic('zzzbesideself')] }));
        await load(
            entryOf('self.json', [
                { source: 'File', pathOrUrl: './self.json' },
                { source: 'File', pathOrUrl: './beside.json' },
            ])
        );

        assert.ok(ScribeMechanicHandler.registry.mechanic.getMechanicByName('zzzbesideself'));
        assert.strictEqual(errors.length, 1, errors.join('\n'));
        assert.match(errors[0], /Circular/);
    });
});
