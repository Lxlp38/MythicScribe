import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { URI } from 'vscode-uri';
import type { CompletionItem } from 'vscode-languageserver-types';

import { isConditionAction } from '../../../src/core/datasets/conditionActions';
import { readAndUseDatasets } from '../../../src/core/datasets/datasetLoader';
import {
    CONDITION_ACTIONS_DATASET,
    MECHANIC_FOLDERS,
    META_DATASETS,
    META_KEYWORDS_DATASET,
    PLACEHOLDERS_FOLDER,
    VERSIONLESS_ENUMS_FOLDER,
} from '../../../src/core/datasets/publishedDatasets';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { placeholderCompletionsAt } from '../../../src/core/datasets/ScribePlaceholder';
import { type CoreLogger, setLogger } from '../../../src/core/log';
import { type CustomDataset, setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';
import { shippedDatasets } from '../shippedDatasets';

/** A Mechanic of a Custom dataset, with the empty values of what it does not say. */
function mechanic(name: string, plugin = 'MythicMobs', description = '') {
    return { plugin, class: name, name: [name], description, link: '', attributes: [] };
}

/** A Placeholder of a Custom dataset. */
function placeholder(description: string, returnType = 'ZZZTYPE', aliases: string[] = []) {
    return { aliases, description, returnType };
}

/** A Meta keyword of a Custom dataset, which returns a `STRING`. */
function metaKeyword(keyword: string, originType: string, returnValue: string) {
    return { keyword, originType, returnType: 'STRING', returnValue };
}

/** The completions at the end of `<` and the text of a placeholder being written. */
function placeholderCompletions(written: string): CompletionItem[] {
    return placeholderCompletionsAt(`<${written}`, written.length + 1) ?? [];
}

/** What a completion shows: its description and the type it returns. */
function shownWith(item: CompletionItem | undefined) {
    const documentation = item?.documentation;
    const text = typeof documentation === 'object' ? documentation.value : documentation;
    return { text, type: item?.detail };
}

/** The completion of this label at the end of a placeholder being written. */
function completionOf(written: string, label: string): CompletionItem | undefined {
    return placeholderCompletions(written).find((item) => item.label === label);
}

/** The completion of a whole placeholder: of its last segment, after the segments before it. */
function completionOfPlaceholder(name: string): CompletionItem | undefined {
    const dot = name.lastIndexOf('.');
    return completionOf(name.slice(0, dot + 1), name.slice(dot + 1).toLowerCase());
}

/** A placeholder of plain segments: none is an Enum, as `[Stat]`, or has attributes. */
function isPlain(name: string): boolean {
    return !/[[{]/.test(name);
}

/** The shipped Placeholder Datasets, their Plugins in the order of `meta/plugins.json`. */
function builtInPlaceholderPaths(): string[] {
    const plugins = shippedDatasets().list<string>(META_DATASETS.plugins);
    const rank = (file: string) => {
        const index = plugins.indexOf(path.basename(file, '.json'));
        return index === -1 ? plugins.length : index;
    };
    return shippedDatasets()
        .pathsIn(PLACEHOLDERS_FOLDER)
        .filter((file) => file !== META_KEYWORDS_DATASET)
        .sort((a, b) => rank(a) - rank(b));
}

/** The shipped Placeholders of a Placeholder Dataset. */
function builtInPlaceholders(
    file: string
): Record<string, { aliases: string[]; description: string }> {
    return shippedDatasets().object(file);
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
    /** The Plugins that the loader asked `isPluginEnabled` about. */
    let asked: Set<string>;
    let warnings: string[];
    /** The warnings that show a message, as those that are not `silent` do. */
    let shownWarnings: string[];
    let errors: string[];
    /** The Minecraft versions that the shipped Datasets have, the one in use first. */
    let versions: string[];

    suiteSetup(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        versions = shippedDatasets().list<string>(META_DATASETS.minecraftVersions);
        setSettings(
            defaultSettings({
                customDatasets: () => Promise.resolve(customDatasets),
                isPluginEnabled: (plugin) => {
                    if (plugin !== undefined) {
                        asked.add(plugin);
                    }
                    return plugin === undefined || !disabled.has(plugin);
                },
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
        asked = new Set();
        warnings = [];
        shownWarnings = [];
        errors = [];
        setLogger({
            ...quiet,
            warn: (message, options) => {
                warnings.push(message);
                if (!options?.silent) {
                    shownWarnings.push(message);
                }
            },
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
        const [builtInPath] = shippedDatasets().pathsIn(MECHANIC_FOLDERS.mechanic);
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
        const [builtInPath] = shippedDatasets().pathsIn(VERSIONLESS_ENUMS_FOLDER);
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

    test('a path that is left out, a meta/ list or one of no kind, is logged without a message', async function () {
        this.timeout(60000);
        await load(
            entryOf(
                'leftout.json',
                inShape({
                    [META_DATASETS.plugins]: ['ZzzPlugin'],
                    'nowhere/Custom.json': {},
                })
            )
        );

        for (const leftOut of [META_DATASETS.plugins, 'nowhere/Custom.json']) {
            assert.ok(
                warnings.some((warning) => warning.includes(leftOut)),
                `${leftOut} in ${warnings.join('\n')}`
            );
        }
        assert.deepStrictEqual(shownWarnings, []);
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

    test('a Placeholder of a new Plugin completes, with its description and the type it returns', async function () {
        this.timeout(60000);
        await load(
            entryOf(
                'placeholders.json',
                inShape({
                    'placeholders/ZzzPlugin.json': {
                        'zzzscope.zzzname': placeholder('the custom one'),
                    },
                })
            )
        );

        assert.ok(completionOf('', 'zzzscope'));
        assert.deepStrictEqual(shownWith(completionOf('zzzscope.', 'zzzname')), {
            text: 'the custom one',
            type: 'ZZZTYPE',
        });
        assert.deepStrictEqual(errors, []);
    });

    test('a Placeholder with a built-in name replaces it, even in the Dataset of a Plugin merged before', async function () {
        this.timeout(60000);
        const files = builtInPlaceholderPaths();
        const [first, last] = [files[0], files[files.length - 1]];
        const name = Object.keys(builtInPlaceholders(last)).find(isPlain)!;
        await load(
            entryOf(
                'replaced.json',
                inShape({ [first]: { [name]: placeholder('the custom one') } })
            )
        );

        assert.deepStrictEqual(shownWith(completionOfPlaceholder(name)), {
            text: 'the custom one',
            type: 'ZZZTYPE',
        });
        assert.deepStrictEqual(errors, []);
    });

    test("a later Custom dataset's Placeholder under a listed Plugin wins over an earlier one's of the same name under an unlisted Plugin", async function () {
        this.timeout(60000);
        const [listed] = shippedDatasets().list<string>(META_DATASETS.plugins);
        await load(
            entryOf(
                'earlierplaceholder.json',
                inShape({
                    'placeholders/ZzzPlugin.json': {
                        'zzzscope.zzzname': placeholder('the earlier one'),
                    },
                })
            ),
            entryOf(
                'laterplaceholder.json',
                inShape({
                    [`${PLACEHOLDERS_FOLDER}/${listed}.json`]: {
                        'zzzscope.zzzname': placeholder('the later one'),
                    },
                })
            )
        );

        assert.deepStrictEqual(shownWith(completionOf('zzzscope.', 'zzzname')), {
            text: 'the later one',
            type: 'ZZZTYPE',
        });
        assert.deepStrictEqual(errors, []);
    });

    test("turning a Placeholder Dataset's Plugin off hides its Placeholders, a Custom one's", async function () {
        this.timeout(60000);
        const entry = entryOf(
            'pluginplaceholders.json',
            inShape({ 'placeholders/ZzzPlugin.json': { 'zzzscope.zzzname': placeholder('') } })
        );
        await load(entry);
        assert.ok(completionOf('', 'zzzscope'));

        disabled = new Set(['ZzzPlugin']);
        await load(entry);

        assert.strictEqual(completionOf('', 'zzzscope'), undefined);
        assert.deepStrictEqual(errors, []);
    });

    test("turning a Placeholder Dataset's Plugin off hides its Placeholders, a built-in one's", async function () {
        this.timeout(60000);
        const files = builtInPlaceholderPaths();
        /** The first segments of the Placeholders of a file, as completions offer them. */
        const firstSegments = (file: string) =>
            Object.entries(builtInPlaceholders(file))
                .flatMap(([name, { aliases }]) => [name, ...aliases])
                .map((written) => written.split('.')[0].toLowerCase())
                .filter(isPlain);
        const [file, own] = files
            .map((each): [string, string[]] => {
                const others = new Set(
                    files.filter((other) => other !== each).flatMap(firstSegments)
                );
                const segments = new Set(firstSegments(each));
                return [each, [...segments].filter((segment) => !others.has(segment))];
            })
            .find(([, segments]) => segments.length > 0)!;
        const offered = () => placeholderCompletions('').map(({ label }) => label);
        await load();
        for (const segment of own) {
            assert.ok(offered().includes(segment), segment);
        }

        disabled = new Set([path.basename(file, '.json')]);
        await load();

        assert.deepStrictEqual(
            own.filter((segment) => offered().includes(segment)),
            []
        );
        assert.deepStrictEqual(errors, []);
    });

    test('turning Plugins on and off asks of each Placeholder Dataset the Plugin its file names, so MythicScribe.enabledPlugins gains no lower-case key', async function () {
        this.timeout(60000);
        const entry = entryOf(
            'askedplugins.json',
            inShape({ 'placeholders/ZzzPlugin.json': { 'zzzscope.zzzname': placeholder('') } })
        );
        const plugins = [
            ...builtInPlaceholderPaths().map((file) => path.basename(file, '.json')),
            'ZzzPlugin',
        ];
        await load(entry);
        disabled = new Set(plugins);
        await load(entry);

        for (const plugin of plugins) {
            assert.ok(asked.has(plugin), plugin);
            const otherCase = [...asked].filter(
                (name) => name !== plugin && name.toLowerCase() === plugin.toLowerCase()
            );
            assert.deepStrictEqual(otherCase, [], plugin);
        }
    });

    test('a Meta keyword completes after a Placeholder of its type, with what it returns', async function () {
        this.timeout(60000);
        await load(
            entryOf(
                'metakeywords.json',
                inShape({
                    'placeholders/ZzzPlugin.json': { 'zzzscope.zzzname': placeholder('') },
                    'placeholders/metakeywords.json': [
                        metaKeyword('zzzkeyword', 'ZZZTYPE', 'the custom one'),
                    ],
                })
            )
        );

        assert.deepStrictEqual(shownWith(completionOf('zzzscope.zzzname.', 'zzzkeyword')), {
            text: 'the custom one',
            type: 'STRING',
        });
        assert.deepStrictEqual(errors, []);
    });

    test('a Meta keyword with a built-in keyword replaces it', async function () {
        this.timeout(60000);
        const { keyword } = shippedDatasets()
            .list<{ keyword: string; originType: string }>(META_KEYWORDS_DATASET)
            .find((builtIn) => builtIn.originType === 'ALL' && isPlain(builtIn.keyword))!;
        await load(
            entryOf(
                'replacedkeyword.json',
                inShape({
                    'placeholders/ZzzPlugin.json': { 'zzzscope.zzzname': placeholder('') },
                    'placeholders/metakeywords.json': [
                        metaKeyword(keyword, 'ALL', 'the custom one'),
                    ],
                })
            )
        );

        const completion = completionOf('zzzscope.zzzname.', keyword.toLowerCase());
        assert.deepStrictEqual(shownWith(completion), { text: 'the custom one', type: 'STRING' });
        assert.deepStrictEqual(errors, []);
    });

    test("a later Custom dataset's Meta keyword wins over an earlier one's of the same keyword", async function () {
        this.timeout(60000);
        await load(
            entryOf(
                'earlierkeyword.json',
                inShape({
                    'placeholders/ZzzPlugin.json': { 'zzzscope.zzzname': placeholder('') },
                    'placeholders/metakeywords.json': [
                        metaKeyword('zzzkeyword', 'ZZZTYPE', 'the earlier one'),
                    ],
                })
            ),
            entryOf(
                'laterkeyword.json',
                inShape({
                    'placeholders/metakeywords.json': [
                        metaKeyword('zzzkeyword', 'ZZZTYPE', 'the later one'),
                    ],
                })
            )
        );

        assert.deepStrictEqual(shownWith(completionOf('zzzscope.zzzname.', 'zzzkeyword')), {
            text: 'the later one',
            type: 'STRING',
        });
        assert.deepStrictEqual(errors, []);
    });

    test('a Placeholder Dataset or Meta keywords that cannot be read are left out, with an error that names them, and the built-in Placeholders stay', async function () {
        this.timeout(60000);
        const [file] = builtInPlaceholderPaths();
        const name = Object.keys(builtInPlaceholders(file)).find(isPlain)!;
        await load(
            entryOf(
                'broken.json',
                inShape({
                    'placeholders/ZzzPlugin.json': { 'zzzscope.zzzname': { aliases: 'zzz' } },
                    'placeholders/metakeywords.json': [{ keyword: 'zzzkeyword' }],
                })
            )
        );

        assert.strictEqual(completionOf('', 'zzzscope'), undefined);
        assert.ok(completionOfPlaceholder(name), name);
        assert.strictEqual(errors.length, 2, errors.join('\n'));
        assert.ok(errors[0].includes('placeholders/ZzzPlugin.json'), errors[0]);
        assert.ok(errors[1].includes('placeholders/metakeywords.json'), errors[1]);
    });

    test("a Placeholder named like a built-in Placeholder's alias is its own, and the built-in one loses that alias", async function () {
        this.timeout(60000);
        const [name, { aliases, description }] = builtInPlaceholderPaths()
            .flatMap((file) => Object.entries(builtInPlaceholders(file)))
            .find(([written, entry]) => isPlain(written) && entry.aliases.some(isPlain))!;
        const alias = aliases.find(isPlain)!;
        await load(
            entryOf(
                'alias.json',
                inShape({
                    'placeholders/ZzzPlugin.json': { [alias]: placeholder('the custom one') },
                })
            )
        );

        assert.deepStrictEqual(shownWith(completionOfPlaceholder(alias)), {
            text: 'the custom one',
            type: 'ZZZTYPE',
        });
        assert.strictEqual(shownWith(completionOfPlaceholder(name)).text, description);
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
