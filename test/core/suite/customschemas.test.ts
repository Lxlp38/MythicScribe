import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { URI } from 'vscode-uri';

import { splitCursor } from '../cursorMarker';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';
import { quiet } from '../quietLogger';
import {
    shippedDatasets,
    shippedFileTypes,
    shippedNodeFileTypeOfOtherPlugin,
} from '../shippedDatasets';
import { completionsAt } from '../../../src/core/completions';
import { readAndUseDatasets } from '../../../src/core/datasets/datasetLoader';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { type ComposedEnum } from '../../../src/core/datasets/types/Enum';
import { type SchemaDataset } from '../../../src/core/datasets/types/Schema';
import { VERSIONLESS_ENUMS_FOLDER } from '../../../src/core/datasets/publishedDatasets';
import { getSchema } from '../../../src/core/datasets/schemaDatasets';
import {
    getFileType,
    getNodeFileType,
    isMythicFile,
    isNodeKind,
    nodeKinds,
} from '../../../src/core/fileType';
import { findLinks } from '../../../src/core/links';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import { setLogger } from '../../../src/core/log';
import { type CustomDataset, setSettings } from '../../../src/core/settings';

const description = '';

/** A file of the folder of the File type, below `MythicMobs/`. */
function fileIn(folder: string, name = 'custom.yml'): string {
    return URI.file(`/srv/MythicMobs/${folder}/${name}`).toString();
}

/** A file of mobs. */
const mobFile = () => fileIn(shippedFileTypes().mob.folder!);

/** The path of the Schema of the shipped mobs. */
const mobSchemaPath = () => `schemas/${shippedFileTypes().mob.schema}.json`;

/** The labels of the completions at the `|` of the text of a file. */
function labelsAt(uri: string, textWithCursor: string, trigger?: string): string[] {
    const { text, offset } = splitCursor(textWithCursor);
    const fileType = getFileType(uri);
    assert.ok(fileType, `${uri} has no File type`);
    return (completionsAt(text, offset, fileType, trigger, { indent: 2 }) ?? []).map(
        ({ label }) => label
    );
}

// Custom datasets in the Dataset shape that add Schemas, File types and Composed Enums, read by
// the loader on top of the Datasets that the extension ships.
suite('Custom Schemas, File types and Composed Enums', () => {
    let folder: string;
    let customDatasets: CustomDataset[];
    let warnings: string[];
    let errors: string[];

    suiteSetup(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        setSettings(defaultSettings({ customDatasets: () => Promise.resolve(customDatasets) }));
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
        warnings = [];
        errors = [];
        setLogger({
            ...quiet,
            warn: (message) => warnings.push(message),
            error: (error, message) => errors.push(`${message}: ${String(error)}`),
        });
    });

    teardown(() => setLogger(quiet));

    /** Loads the shipped Datasets with a Custom dataset of these Datasets, as the extension does. */
    async function load(datasets: Record<string, unknown>, name = 'custom.json') {
        const file = path.join(folder, name);
        fs.writeFileSync(file, JSON.stringify({ shape: 3, datasets }));
        customDatasets = [{ source: 'File', pathOrUrl: URI.file(file).toString() }];
        assert.ok(await readAndUseDatasets(nodeDatasetHost(folder)));
    }

    suite('Schemas merge by Option', () => {
        test('one option in a Custom Schema of mobs is offered in a mob, next to the built-in options', async function () {
            this.timeout(60000);
            const [builtIn] = Object.keys(shippedDatasets().object<SchemaDataset>(mobSchemaPath()));
            await load({
                [mobSchemaPath()]: { ZzzOption: { type: 'string', description } },
            });

            const offered = labelsAt(mobFile(), 'a:\n  |');
            assert.ok(offered.includes('ZzzOption'), offered.join());
            assert.ok(offered.includes(builtIn), offered.join());
            assert.deepStrictEqual(errors, []);
        });

        /** The built-in options of mobs that have Aliases, with them. */
        function optionsWithAliases(): [string, string[]][] {
            return Object.entries(shippedDatasets().object<SchemaDataset>(mobSchemaPath())).flatMap(
                ([key, { aliases }]): [string, string[]][] =>
                    aliases?.length ? [[key, aliases]] : []
            );
        }

        test('an option of the same key replaces the whole built-in one', async function () {
            this.timeout(60000);
            const [, [replaced, aliases]] = optionsWithAliases();
            await load({
                [mobSchemaPath()]: { [replaced]: { type: 'string', description: 'zzz custom' } },
            });

            const mob = getSchema(shippedFileTypes().mob.schema!);
            assert.strictEqual(mob[replaced].description, 'zzz custom');
            // It brings all its fields: it has no Aliases, as it lists none.
            assert.strictEqual(mob[replaced].aliases, undefined);
            for (const alias of aliases) {
                assert.strictEqual(mob[alias], undefined, alias);
            }
            assert.deepStrictEqual(errors, []);
        });

        test('a Custom option whose key is an Alias of a built-in option is offered as its own option, and the built-in one loses that Alias', async function () {
            this.timeout(60000);
            const [[option, [alias, ...otherAliases]]] = optionsWithAliases();
            await load({
                [mobSchemaPath()]: { [alias]: { type: 'string', description: 'zzz its own' } },
            });

            const mob = getSchema(shippedFileTypes().mob.schema!);
            assert.strictEqual(mob[alias].description, 'zzz its own');
            assert.strictEqual(mob[alias].aliasOf, undefined);
            assert.ok(!(mob[option].aliases ?? []).includes(alias), String(mob[option].aliases));
            for (const kept of otherAliases) {
                assert.strictEqual(mob[kept].aliasOf, option, kept);
            }
            const offered = labelsAt(mobFile(), 'a:\n  |');
            assert.ok(offered.includes(alias), offered.join());
            assert.ok(offered.includes(option), offered.join());
            assert.deepStrictEqual(errors, []);
        });

        test('a Custom Option with template: true holds the names of templates', async function () {
            this.timeout(60000);
            await load({
                [mobSchemaPath()]: {
                    ZzzParents: { type: 'csv', of: 'mob', template: true, description },
                },
            });

            const mob = getFileType(mobFile())!;
            assert.deepStrictEqual(
                findLinks('a:\n  ZzzParents: A, B\n', mob).map(
                    ({ kind, nodeKinds, name }) => `${kind} ${nodeKinds.join('|')} ${name}`
                ),
                ['template mob A', 'template mob B']
            );
            assert.deepStrictEqual(errors, []);
        });

        test('a Custom Schema option with triggers offers the Triggers that implement its type, a Custom one among them', async function () {
            this.timeout(60000);
            const trigger = (name: string, types: string[]) => ({
                plugin: 'MythicMobs',
                class: name,
                name: [name],
                description,
                link: '',
                attributes: [],
                implements: types,
            });
            await load({
                [mobSchemaPath()]: {
                    ZzzSkills: { type: 'list', of: 'mechanic', triggers: ['ZzzType'], description },
                },
                'triggers/ZzzPlugin.json': [
                    trigger('onZzz', ['ZzzType']),
                    trigger('onZzzOther', ['ZzzOtherType']),
                ],
            });

            assert.deepStrictEqual(labelsAt(mobFile(), 'a:\n  ZzzSkills:\n  - message ~|', '~'), [
                'onZzz',
            ]);
            assert.deepStrictEqual(errors, []);
        });
    });

    suite('Composed Enums', () => {
        /** The values of the Enum in use of this name, in order. */
        function valuesOf(name: string): string[] {
            return [...(getScribeEnumHandler().getEnum(name)?.getDataset().keys() ?? [])];
        }

        test('a Custom composed/item.json adds its parts after those of the built-in item', async function () {
            this.timeout(60000);
            const recipe = shippedDatasets().object<ComposedEnum>('composed/item.json');
            const enumPart = recipe.parts.find((part) => part.source === 'enum');
            assert.ok(enumPart?.source === 'enum', 'the built-in item has a part of an Enum');
            const [builtInValue] = valuesOf(enumPart.enum);
            await load({
                'composed/item.json': {
                    description,
                    parts: [{ source: 'values', values: ['ZZZADDED'] }],
                },
            });

            const values = valuesOf('item');
            assert.ok(values.includes(builtInValue), builtInValue);
            assert.strictEqual(values.at(-1), 'ZZZADDED');
            assert.deepStrictEqual(errors, []);
        });

        test('one at a new path adds an Enum that an Option of a Custom Schema can name', async function () {
            this.timeout(60000);
            await load({
                'composed/zzzcomposed.json': {
                    description,
                    parts: [{ source: 'values', values: ['ZZZONE', 'ZZZTWO'] }],
                },
                [mobSchemaPath()]: { ZzzPick: { type: 'enum', enum: 'zzzcomposed', description } },
            });

            assert.deepStrictEqual(valuesOf('zzzcomposed'), ['ZZZONE', 'ZZZTWO']);
            const offered = labelsAt(mobFile(), 'a:\n  ZzzPick: |');
            assert.ok(offered.includes('ZZZONE') && offered.includes('ZZZTWO'), offered.join());
            assert.deepStrictEqual(errors, []);
        });

        test('one at the name of an Enum that is not composed is left out and logged', async function () {
            this.timeout(60000);
            const [enumPath] = shippedDatasets().pathsIn(VERSIONLESS_ENUMS_FOLDER);
            const name = path.basename(enumPath, '.json');
            const before = valuesOf(name);
            await load({
                [`composed/${name}.json`]: {
                    description,
                    parts: [{ source: 'values', values: ['ZZZNOT'] }],
                },
            });

            assert.deepStrictEqual(valuesOf(name), before);
            assert.ok(
                warnings.some((warning) => warning.includes(name) && warning.includes('left out')),
                warnings.join('\n')
            );
        });
    });

    suite('File types merge by key', () => {
        const widget = {
            title: 'ZzzWidget',
            plugin: 'MythicMobs',
            folder: 'ZzzWidgets',
            schema: 'zzzwidget',
            nodes: true,
            builtInNames: 'zzzwidgetnames',
        };
        /** A File type of widgets, whose Nodes name each other, with its Schema and Enums. */
        const widgets = {
            'meta/filetypes.json': { zzzwidget: widget },
            'schemas/zzzwidget.json': {
                Parent: { type: 'enum', enum: 'zzzwidget', description: 'the parent' },
            },
            'composed/zzzwidget.json': {
                description,
                parts: [{ source: 'nodes', fileType: 'zzzwidget' }],
            },
            'mythic/zzzwidgetnames.json': { BUILTIN: { description } },
        };

        teardown(() =>
            setSettings(defaultSettings({ customDatasets: () => Promise.resolve(customDatasets) }))
        );

        test('a Custom File type and its Schema give completions in a file of that type', async function () {
            this.timeout(60000);
            await load(widgets);

            assert.strictEqual(getFileType(fileIn('ZzzWidgets'))?.key, 'zzzwidget');
            assert.deepStrictEqual(labelsAt(fileIn('ZzzWidgets'), 'a:\n  |'), ['Parent']);
            assert.deepStrictEqual(errors, []);
        });

        test('a Custom File type with nodes and builtInNames makes the top-level keys of its files Nodes, with Links and Findings, and a Built-in name is a Link only while a file defines it', async function () {
            this.timeout(60000);
            setSettings(
                defaultSettings({
                    customDatasets: () => Promise.resolve(customDatasets),
                    checkLevel: () => 'warning',
                })
            );
            await load(widgets);
            const fileType = getNodeFileType(fileIn('ZzzWidgets'));
            assert.strictEqual(fileType?.kind, 'zzzwidget');
            const store = new NodeStore();
            const uri = fileIn('ZzzWidgets', 'w.yml');
            store.replaceDocument(
                uri,
                fileType,
                'Gear:\n  Parent: Cog\nCog:\n  Parent: Missing\nBolt:\n  Parent: BUILTIN\n'
            );
            const linksOf = (name: string) =>
                store
                    .linksOf(store.getNode('zzzwidget', name)!)
                    .map(({ link }) => `${link.nodeKinds.join('|')} ${link.name}`);

            assert.deepStrictEqual(
                store
                    .nodesOf('zzzwidget')
                    .map(({ name }) => name.text)
                    .sort(),
                ['Bolt', 'Cog', 'Gear']
            );
            assert.deepStrictEqual(linksOf('Gear'), ['zzzwidget Cog']);
            assert.deepStrictEqual(
                store.findingsOf(uri).map(({ check, message }) => `${check}: ${message}`),
                ['missing-node: Unresolved zzzwidget at Cog -> Missing']
            );
            assert.deepStrictEqual(linksOf('Bolt'), []);

            store.replaceDocument(
                fileIn('ZzzWidgets', 'b.yml'),
                fileType,
                'BUILTIN:\n  Parent: Cog\n'
            );

            assert.deepStrictEqual(linksOf('Bolt'), ['zzzwidget BUILTIN']);
            assert.deepStrictEqual(errors, []);
        });

        test('a Custom File type at a built-in key replaces the whole entry: without nodes, its files hold no Nodes', async function () {
            this.timeout(60000);
            const { nodes, ...withoutNodes } = shippedFileTypes().mob;
            assert.strictEqual(nodes, true);
            await load({ 'meta/filetypes.json': { mob: withoutNodes } });

            assert.strictEqual(getFileType(mobFile())?.key, 'mob');
            assert.strictEqual(getNodeFileType(mobFile()), undefined);
            assert.deepStrictEqual(errors, []);
        });
    });

    suite('File types follow MythicScribe.enabledPlugins', () => {
        /** A File type of widgets, with nodes, of a Plugin of its own. */
        const widgets = {
            'meta/filetypes.json': {
                zzzwidget: {
                    title: 'ZzzWidget',
                    plugin: 'ZzzPlugin',
                    folder: 'ZzzWidgets',
                    nodes: true,
                },
            },
        };

        teardown(() =>
            setSettings(defaultSettings({ customDatasets: () => Promise.resolve(customDatasets) }))
        );

        /** Loads these Datasets with the Plugins `off` turned off, and every other one on. */
        async function loadWithPluginsOff(datasets: Record<string, unknown>, ...off: string[]) {
            setSettings(
                defaultSettings({
                    customDatasets: () => Promise.resolve(customDatasets),
                    isPluginEnabled: (plugin) => plugin === undefined || !off.includes(plugin),
                })
            );
            await load(datasets);
        }

        test('a file of a built-in File type whose Plugin is off is a MythicMobs file with no File type, and its kind is no kind of Node, until the Plugin is turned back on', async function () {
            this.timeout(60000);
            const [kind, { plugin, folder }] = shippedNodeFileTypeOfOtherPlugin();
            const file = fileIn(folder);

            await loadWithPluginsOff({}, plugin);

            assert.ok(isMythicFile(file));
            assert.strictEqual(getFileType(file), undefined);
            assert.strictEqual(getNodeFileType(file), undefined);
            assert.ok(!isNodeKind(kind));
            assert.ok(!nodeKinds().includes(kind));

            await loadWithPluginsOff({});

            assert.strictEqual(getNodeFileType(file)?.kind, kind);
            assert.ok(nodeKinds().includes(kind));
            assert.deepStrictEqual(errors, []);
        });

        test('a Custom File type with nodes whose Plugin is off makes no Nodes, until the Plugin is turned back on', async function () {
            this.timeout(60000);
            const file = fileIn('ZzzWidgets');

            await loadWithPluginsOff(widgets, 'ZzzPlugin');

            assert.ok(isMythicFile(file));
            assert.strictEqual(getFileType(file), undefined);
            assert.strictEqual(getNodeFileType(file), undefined);
            assert.ok(!isNodeKind('zzzwidget'));
            const store = new NodeStore();
            /** Reads the file into the store as the workspace sync does: a file with no kind of Node is skipped. */
            const read = () => {
                const found = getNodeFileType(file);
                if (found) {
                    store.replaceDocument(file, found, 'Gear:\n  Size: 1\n');
                }
            };
            const gears = () => store.nodesOf('zzzwidget').map(({ name }) => name.text);
            read();
            assert.deepStrictEqual(gears(), []);

            await loadWithPluginsOff(widgets);

            assert.strictEqual(getNodeFileType(file)?.kind, 'zzzwidget');
            read();
            assert.deepStrictEqual(gears(), ['Gear']);
            assert.deepStrictEqual(errors, []);
        });

        test('a File type whose Plugin is off keeps its files from a File type that matches later in their path', async function () {
            this.timeout(60000);
            const [, { folder }] = shippedNodeFileTypeOfOtherPlugin();
            const file = fileIn(`ZzzWidgets/${folder}`);

            await loadWithPluginsOff(widgets, 'ZzzPlugin');

            assert.ok(isMythicFile(file));
            assert.strictEqual(getFileType(file), undefined);
            assert.deepStrictEqual(errors, []);
        });
    });

    test('a Custom meta/keyaliases.json or meta/triggertypes.json is logged as not read, and the rest of the file loads', async function () {
        this.timeout(60000);
        const notRead = ['meta/keyaliases.json', 'meta/triggertypes.json'];
        await load({
            ...Object.fromEntries(notRead.map((path) => [path, {}])),
            [mobSchemaPath()]: { ZzzWithMeta: { type: 'string', description } },
        });

        assert.ok(labelsAt(mobFile(), 'a:\n  |').includes('ZzzWithMeta'));
        for (const path of notRead) {
            assert.ok(
                warnings.some(
                    (warning) =>
                        warning.includes(path) &&
                        warning.includes('custom.json') &&
                        warning.includes('nothing reads it')
                ),
                `${path} in ${warnings.join('\n')}`
            );
        }
        assert.deepStrictEqual(errors, []);
    });
});
