import * as assert from 'assert';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import {
    addCustomEnums,
    addCustomMechanics,
    readCustomDatasets,
} from '../../../src/core/datasets/customDatasets';
import { composedEnumHoldsWord } from '../../../src/core/datasets/composedEnums';
import {
    addCustomDataset,
    createBundleDataset,
    removeCustomDataset,
} from '../../../src/common/datasets/customDatasetCommands';
import { extensionFiles } from '../../../src/common/datasets/extensionDatasetHost';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { MythicAttribute, ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { getLogger, type LogOptions } from '../../../src/core/log';
import { extensionSettings } from '../../../src/common/providers/configProvider';
import { setSettings } from '../../../src/core/settings';
import { useShippedComposedEnums } from '../../core/shippedDatasets';
import { removeTestFolder } from '../removeTestFolder';

// Two Attributes in both shapes: one of an Enum, one with a Java class only.
const oldAttributes = [
    {
        name: ['block', 'b'],
        type: 'String',
        enum: 'MATERIAL',
        list: true,
        description: 'the block',
        link: 'https://example.com',
        default_value: 'STONE',
        inheritable: true,
    },
    { name: ['mode'], type: 'Enum', enum: 'SET,ADD', description: '', default_value: '' },
    { name: ['force'], type: 'PlaceholderBoolean', description: '', default_value: 'false' },
    { name: ['amount'], type: 'PlaceholderInteger', description: '', default_value: null },
    { name: ['when'], type: 'String', enum: 'Conditions', description: '', default_value: '' },
];
const newAttributes = [
    {
        name: ['block', 'b'],
        type: 'list',
        of: 'material',
        codeType: 'String',
        description: 'the block',
        link: 'https://example.com',
        default_value: 'STONE',
        inheritable: true,
    },
    {
        name: ['mode'],
        type: 'enum',
        values: ['SET', 'ADD'],
        codeType: 'Enum',
        description: '',
        default_value: '',
    },
    {
        name: ['force'],
        type: 'boolean',
        codeType: 'PlaceholderBoolean',
        description: '',
        default_value: 'false',
    },
    {
        name: ['amount'],
        type: 'integer',
        codeType: 'PlaceholderInteger',
        description: '',
        default_value: null,
    },
    {
        name: ['when'],
        type: 'enum',
        enum: 'conditions',
        codeType: 'String',
        description: '',
        default_value: '',
    },
];

function mechanics(name: string, attributes: unknown[]) {
    return [
        {
            plugin: 'MythicMobs',
            class: name,
            name: [name],
            description: '',
            link: '',
            attributes,
        },
    ];
}

function enumValues(attributes: unknown[]) {
    return { FIRST: { description: 'the first', attributes }, SECOND: { name: ['ALIAS'] } };
}

function seenBy(attribute: MythicAttribute) {
    const dataset = attribute.enum?.getDataset();
    return {
        name: attribute.name,
        shown: attribute.displayType,
        completions: dataset && Array.from(dataset.keys()),
        special: attribute.specialValue,
        link: attribute.link,
        default: attribute.default_value,
        description: attribute.description,
    };
}

const expected = [
    {
        name: ['block', 'b'],
        shown: 'String',
        completions: ['STONE', 'DIRT'],
        special: undefined,
        link: 'https://example.com',
        default: 'STONE',
        description: 'the block',
    },
    {
        name: ['mode'],
        shown: 'Enum',
        completions: ['SET', 'ADD'],
        special: undefined,
        link: '',
        default: '',
        description: '',
    },
    {
        name: ['force'],
        shown: 'PlaceholderBoolean',
        completions: ['true', 'false'],
        special: undefined,
        link: '',
        default: 'false',
        description: '',
    },
    {
        name: ['amount'],
        shown: 'PlaceholderInteger',
        completions: undefined,
        special: undefined,
        link: '',
        default: null,
        description: '',
    },
    {
        name: ['when'],
        shown: 'String',
        completions: undefined,
        special: 'conditions',
        link: '',
        default: '',
        description: '',
    },
];

suite('Custom Datasets', () => {
    let folder: string;
    let server: http.Server;
    let errors: sinon.SinonStub;

    suiteSetup(async () => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        server = http.createServer((request, response) => {
            response.end(fs.readFileSync(path.join(folder, path.basename(request.url!))));
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        setSettings(extensionSettings);
    });

    suiteTeardown(() => {
        server.close();
        removeTestFolder(folder);
    });

    setup(() => {
        ScribeMechanicHandler.emptyDatasets();
        const handler = getScribeEnumHandler();
        handler.emptyDatasets();
        handler.initializeFormatEnums();
        handler.addLambdaEnum('material', ['STONE', 'DIRT']);
        errors = sinon.stub(getLogger(), 'error');
    });

    teardown(() => sinon.restore());

    function write(name: string, content: unknown) {
        fs.writeFileSync(path.join(folder, name), JSON.stringify(content));
    }

    function pathOrUrl(source: string, name: string) {
        return source === 'File'
            ? vscode.Uri.file(path.join(folder, name)).toString()
            : `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}`;
    }

    async function load(...customDatasets: unknown[]) {
        sinon.stub(vscode.workspace, 'getConfiguration').returns({
            get: (key: string) => (key === 'customDatasets' ? customDatasets : undefined),
            inspect: () => undefined,
            update: () => Promise.resolve(),
            has: () => true,
        } as unknown as vscode.WorkspaceConfiguration);
        // As the loader adds them, after the built-in Datasets.
        const files = await readCustomDatasets({
            files: extensionFiles,
            fetch,
            storageFolder: vscode.Uri.file(path.join(folder, 'storage')).toString(),
            runtime: 'desktop',
        });
        addCustomEnums(getScribeEnumHandler(), files);
        addCustomMechanics(files);
    }

    function loaded(name: string) {
        return ScribeMechanicHandler.registry.mechanic
            .getMechanicByName(name)
            ?.getMyAttributes()
            .map(seenBy);
    }

    for (const source of ['File', 'Link']) {
        for (const [shape, contentOf] of [
            ['old', () => mechanics(`old${source}`, oldAttributes)],
            ['new', () => ({ version: 2, data: mechanics(`new${source}`, newAttributes) })],
        ] as const) {
            const name = `${shape}${source}`;

            test(`Mechanics in the ${shape} shape load from a ${source}`, async () => {
                write(`${name}.json`, contentOf());
                await load({
                    elementType: 'Mechanic',
                    source,
                    pathOrUrl: pathOrUrl(source, `${name}.json`),
                });
                assert.deepStrictEqual(loaded(name), expected);
                sinon.assert.notCalled(errors);
            });

            test(`an Enum in the ${shape} shape loads from a ${source}`, async () => {
                const values = enumValues(shape === 'old' ? oldAttributes : newAttributes);
                write(`${name}enum.json`, shape === 'old' ? values : { version: 2, data: values });
                await load({
                    elementType: 'Enum',
                    source,
                    pathOrUrl: pathOrUrl(source, `${name}enum.json`),
                });
                const found = getScribeEnumHandler().getEnum(`${name}enum`)!;
                const dataset = found.getDataset();
                assert.deepStrictEqual(Array.from(dataset.keys()), ['FIRST', 'SECOND', 'ALIAS']);
                // The Enum's Attributes have the new shape, whatever the file has.
                assert.deepStrictEqual(
                    found.getAttributes().map(({ name, type, of, codeType }) => ({
                        name,
                        type,
                        of,
                        codeType,
                    })),
                    newAttributes.map(({ name, type, of, codeType }) => ({
                        name,
                        type,
                        of,
                        codeType,
                    }))
                );
                sinon.assert.notCalled(errors);
            });
        }

        test(`a bundle from a ${source} holds files of both shapes`, async () => {
            write(`bundledOld${source}.json`, mechanics(`bundledOld${source}`, oldAttributes));
            write(`bundledNew${source}.json`, {
                version: 2,
                data: mechanics(`bundledNew${source}`, newAttributes),
            });
            write(
                `bundle${source}.json`,
                ['Old', 'New'].map((shape) => ({
                    elementType: 'Mechanic',
                    source,
                    pathOrUrl: `./bundled${shape}${source}.json`,
                }))
            );
            await load({
                elementType: 'Bundle',
                source,
                pathOrUrl: pathOrUrl(source, `bundle${source}.json`),
            });
            assert.deepStrictEqual(loaded(`bundledOld${source}`), expected);
            assert.deepStrictEqual(loaded(`bundledNew${source}`), expected);
            sinon.assert.notCalled(errors);
        });
    }

    test('removing datasets ends once the setting without them is saved', async () => {
        const entry = (name: string) => ({
            elementType: 'Mechanic',
            source: 'File',
            pathOrUrl: pathOrUrl('File', name),
        });
        const saved: unknown[] = [];
        // The first pick is the scope, Global; the second picks the first and the last dataset.
        (sinon.stub(vscode.window, 'showQuickPick') as sinon.SinonStub)
            .onFirstCall()
            .callsFake((items: readonly unknown[]) => Promise.resolve(items[0]))
            .onSecondCall()
            .callsFake((items: readonly unknown[]) => Promise.resolve([items[0], items[2]]));
        sinon.stub(vscode.workspace, 'getConfiguration').returns({
            inspect: () => ({
                globalValue: [entry('first.json'), entry('kept.json'), entry('last.json')],
            }),
            update: (_key: string, value: unknown) =>
                new Promise<void>((resolve) =>
                    setTimeout(() => {
                        saved.push(structuredClone(value));
                        resolve();
                    }, 10)
                ),
        } as unknown as vscode.WorkspaceConfiguration);

        await removeCustomDataset();

        assert.deepStrictEqual(saved.at(-1), [entry('kept.json')]);
    });

    test('removing no datasets leaves the Workspace inheriting the Global ones', async () => {
        // The first pick is the scope, Workspace, which has no datasets of its own; the second picks none.
        (sinon.stub(vscode.window, 'showQuickPick') as sinon.SinonStub)
            .onFirstCall()
            .callsFake((items: readonly unknown[]) => Promise.resolve(items[1]))
            .onSecondCall()
            .resolves([]);
        const update = sinon.stub().resolves();
        sinon.stub(vscode.workspace, 'getConfiguration').returns({
            inspect: () => ({
                globalValue: [
                    {
                        elementType: 'Mechanic',
                        source: 'File',
                        pathOrUrl: pathOrUrl('File', 'global.json'),
                    },
                ],
            }),
            update,
        } as unknown as vscode.WorkspaceConfiguration);

        await removeCustomDataset();

        sinon.assert.notCalled(update);
    });

    /**
     * The Global entries of the setting are these, and the commands save it into the list it
     * gives, the last save last.
     */
    function globalSetting(entries: unknown[]): unknown[][] {
        const saved: unknown[][] = [];
        sinon.stub(vscode.workspace, 'getConfiguration').returns({
            get: () => entries,
            inspect: () => ({ globalValue: entries }),
            update: (_key: string, value: unknown[]) => {
                saved.push(structuredClone(value));
                return Promise.resolve();
            },
        } as unknown as vscode.WorkspaceConfiguration);
        return saved;
    }

    /** Loads the setting as the commands saved it last, in place of the one they read. */
    async function loadSaved(saved: unknown[][]) {
        (vscode.workspace.getConfiguration as sinon.SinonStub).restore();
        await load(...saved.at(-1)!);
    }

    /**
     * The quick picks answer, in order, Global for the scope, then each the items whose labels are
     * or start with its words.
     */
    function pick(...answers: string[][]) {
        const quickPick = sinon.stub(vscode.window, 'showQuickPick') as sinon.SinonStub;
        [['Global'], ...answers].forEach((answer, call) => {
            quickPick.onCall(call).callsFake((items: readonly { label: string }[], options) => {
                const picked = items.filter(({ label }) =>
                    answer.some((words) => label === words || label.startsWith(`${words} `))
                );
                return Promise.resolve(
                    (options as vscode.QuickPickOptions | undefined)?.canPickMany
                        ? picked
                        : picked[0]
                );
            });
        });
        return quickPick;
    }

    /** A Custom dataset of the Dataset shape, with a Mechanic of this name. */
    function inDatasetShape(name: string) {
        return {
            shape: 3,
            datasets: { 'mechanics/MyPlugin.json': mechanics(name, newAttributes) },
        };
    }

    for (const [answer, source] of [
        ['File', 'File'],
        ['URL', 'Link'],
    ] as const) {
        test(`"Add Custom Dataset" adds a ${answer} without elementType, which loads`, async () => {
            const name = `added${source}`;
            write(`${name}.json`, inDatasetShape(name));
            const saved = globalSetting([]);
            pick([answer]);
            sinon
                .stub(vscode.window, 'showOpenDialog')
                .resolves([vscode.Uri.file(path.join(folder, `${name}.json`))]);
            sinon.stub(vscode.window, 'showInputBox').resolves(pathOrUrl(source, `${name}.json`));

            await addCustomDataset();

            assert.deepStrictEqual(saved.at(-1), [
                { source, pathOrUrl: pathOrUrl(source, `${name}.json`) },
            ]);
            await loadSaved(saved);
            assert.deepStrictEqual(loaded(name), expected);
            sinon.assert.notCalled(errors);
        });
    }

    test('"Add Custom Dataset" adds to the entries of the chosen scope, not to those it inherits', async () => {
        const entry = (name: string) => ({ source: 'File', pathOrUrl: pathOrUrl('File', name) });
        write('added.json', inDatasetShape('added'));
        const saved: unknown[][] = [];
        // The Workspace's own list hides the Global one, so the merged value is the Workspace's.
        sinon.stub(vscode.workspace, 'getConfiguration').returns({
            get: () => [entry('workspace.json')],
            inspect: () => ({
                globalValue: [entry('global.json')],
                workspaceValue: [entry('workspace.json')],
            }),
            update: (_key: string, value: unknown[]) => {
                saved.push(structuredClone(value));
                return Promise.resolve();
            },
        } as unknown as vscode.WorkspaceConfiguration);
        pick(['File']);
        sinon
            .stub(vscode.window, 'showOpenDialog')
            .resolves([vscode.Uri.file(path.join(folder, 'added.json'))]);

        await addCustomDataset();

        assert.deepStrictEqual(saved.at(-1), [entry('global.json'), entry('added.json')]);
    });

    suite('from the Dataset catalog', () => {
        const catalogued = 'https://example.com/catalogued.mythicdatasets.json';
        const catalog = [
            {
                id: 'someone/catalogued',
                name: 'Catalogued mobs',
                description: 'The mechanics of MyPlugin.',
                plugins: ['MyPlugin'],
                license: 'MIT',
                maintainers: ['someone'],
                url: catalogued,
            },
        ];
        /** The URL of each request, in order. */
        let asked: string[];
        /** How raw and jsDelivr answer a request for the catalog. */
        let raw: () => Promise<Response>;
        let jsdelivr: () => Promise<Response>;

        setup(() => {
            asked = [];
            raw = () => sent(catalog);
            jsdelivr = () => Promise.reject(new Error('jsDelivr was not expected to be asked'));
            // The publisher hosts the Custom dataset; the catalog is on raw and jsDelivr.
            sinon.stub(globalThis, 'fetch').callsFake((input) => {
                const url = String(input);
                asked.push(url);
                if (url === catalogued) {
                    return sent(inDatasetShape('catalogued'));
                }
                return new URL(url).host === 'raw.githubusercontent.com' ? raw() : jsdelivr();
            });
        });

        function sent(content: unknown): Promise<Response> {
            return Promise.resolve(new Response(JSON.stringify(content), { status: 200 }));
        }

        function answered(status: number): Promise<Response> {
            return Promise.resolve(new Response(null, { status }));
        }

        test('picking an entry adds its url, with the source `Link` and without elementType, which loads', async () => {
            const saved = globalSetting([]);
            pick(['From the Dataset catalog'], ['Catalogued mobs']);

            await addCustomDataset();

            assert.deepStrictEqual(saved.at(-1), [{ source: 'Link', pathOrUrl: catalogued }]);
            await loadSaved(saved);
            assert.deepStrictEqual(loaded('catalogued'), expected);
            sinon.assert.notCalled(errors);
        });

        test('the list shows each entry with its description, Plugins and license, and says that entries are reviewed when added and their data can change afterwards', async () => {
            globalSetting([]);
            // It picks no entry.
            const quickPick = pick(['From the Dataset catalog'], []);

            await addCustomDataset();

            const [items, options] = quickPick.thirdCall.args as [
                vscode.QuickPickItem[],
                vscode.QuickPickOptions,
            ];
            const [item] = items;
            assert.strictEqual(item.label, 'Catalogued mobs');
            const shown = `${item.description} ${item.detail}`;
            for (const part of ['The mechanics of MyPlugin.', 'MyPlugin', 'MIT']) {
                assert.ok(shown.includes(part), `${part} is not in ${shown}`);
            }
            assert.match(
                `${options.title} ${options.placeHolder}`,
                /reviewed when (it is |they are )?added.*can change afterwards/
            );
        });

        test('raw failing reads the catalog from jsDelivr', async () => {
            raw = () => answered(503);
            jsdelivr = () => sent(catalog);
            const saved = globalSetting([]);
            pick(['From the Dataset catalog'], ['Catalogued mobs']);

            await addCustomDataset();

            assert.deepStrictEqual(saved.at(-1), [{ source: 'Link', pathOrUrl: catalogued }]);
            assert.ok(asked.some((url) => new URL(url).host === 'cdn.jsdelivr.net'));
        });

        test('raw and jsDelivr both failing shows an error and adds nothing', async () => {
            raw = () => answered(503);
            jsdelivr = () => Promise.reject(new TypeError('fetch failed'));
            const saved = globalSetting([]);
            const quickPick = pick(['From the Dataset catalog']);

            await addCustomDataset();

            assert.deepStrictEqual(saved, []);
            sinon.assert.calledTwice(quickPick);
            // The error is shown, not only logged.
            const shown = errors
                .getCalls()
                .filter((call) => !(call.args[2] as LogOptions | undefined)?.silent)
                .map((call) => String(call.args[1]));
            assert.strictEqual(shown.length, 1, `shown: ${shown.join(', ')}`);
            assert.match(shown[0], /Dataset catalog/);
        });

        test('an empty catalog says so, and adds nothing', async () => {
            raw = () => sent([]);
            const saved = globalSetting([]);
            const quickPick = pick(['From the Dataset catalog']);
            const said = sinon.stub(getLogger(), 'info');

            await addCustomDataset();

            assert.deepStrictEqual(saved, []);
            sinon.assert.calledTwice(quickPick);
            // Shown, not only logged.
            const shown = said
                .getCalls()
                .filter((call) => !call.args[1]?.silent)
                .map((call) => call.args[0]);
            assert.ok(
                shown.some((message) => /Dataset catalog lists no/.test(message)),
                `shown: ${shown.join(', ')}`
            );
        });

        test('nothing is asked of the catalog until "From the Dataset catalog" is picked', async () => {
            const saved = globalSetting([]);
            pick(['URL']);
            sinon.stub(vscode.window, 'showInputBox').resolves(catalogued);

            await addCustomDataset();

            assert.deepStrictEqual(saved.at(-1), [{ source: 'Link', pathOrUrl: catalogued }]);
            assert.deepStrictEqual(asked, []);
        });
    });

    test('"Add Custom Dataset" can start a new Custom dataset, which it adds and opens', async () => {
        const saved = globalSetting([]);
        pick(['New Custom Dataset']);
        const started = vscode.Uri.file(path.join(folder, 'started.mythicdatasets.json'));
        sinon.stub(vscode.window, 'showSaveDialog').resolves(started);
        const shown = sinon.stub(vscode.window, 'showTextDocument').resolves();

        await addCustomDataset();

        assert.deepStrictEqual(saved.at(-1), [{ source: 'File', pathOrUrl: started.toString() }]);
        assert.strictEqual((shown.firstCall.args[0] as vscode.Uri).toString(), started.toString());
        await loadSaved(saved);
        assert.deepStrictEqual(loaded('MyMechanic'), []);
        sinon.assert.notCalled(errors);
    });

    // A Bundle beside the files it lists, and one in a folder of its own.
    for (const [where, bundleFolder, relative] of [
        ['beside them', '', './'],
        ['in a folder of its own', 'bundles', '../'],
    ]) {
        test(`a Bundle made by "Create Bundle Dataset" ${where} of an old-format entry and a new one loads both`, async () => {
            write('bundledOld.json', mechanics('bundledOld', oldAttributes));
            write('bundledNew.json', inDatasetShape('bundledNew'));
            write('unbundled.json', inDatasetShape('unbundled'));
            const old = {
                elementType: 'Mechanic',
                source: 'File',
                pathOrUrl: pathOrUrl('File', 'bundledOld.json'),
            };
            const unbundled = { source: 'File', pathOrUrl: pathOrUrl('File', 'unbundled.json') };
            const bundledNew = { source: 'File', pathOrUrl: pathOrUrl('File', 'bundledNew.json') };
            const saved = globalSetting([old, bundledNew, unbundled]);
            fs.mkdirSync(path.join(folder, bundleFolder), { recursive: true });
            const bundle = vscode.Uri.file(
                path.join(folder, bundleFolder, 'made.mythicbundle.json')
            );
            pick(['Mechanic bundledOld.json', 'bundledNew.json'], ['Yes']);
            sinon.stub(vscode.window, 'showSaveDialog').resolves(bundle);

            await createBundleDataset();

            const written = JSON.parse(fs.readFileSync(bundle.fsPath, 'utf8')) as unknown;
            assert.deepStrictEqual(written, [
                { ...old, pathOrUrl: `${relative}bundledOld.json` },
                { ...bundledNew, pathOrUrl: `${relative}bundledNew.json` },
            ]);
            assert.deepStrictEqual(saved.at(-1), [
                unbundled,
                { source: 'File', pathOrUrl: bundle.toString() },
            ]);
            await loadSaved(saved);
            assert.deepStrictEqual(loaded('bundledOld'), expected);
            assert.deepStrictEqual(loaded('bundledNew'), expected);
            sinon.assert.notCalled(errors);
        });
    }

    for (const [title, command] of [
        ['Remove Custom Dataset', removeCustomDataset],
        ['Create Bundle Dataset', createBundleDataset],
    ] as const) {
        test(`the picker of "${title}" names an entry without elementType by its file`, async () => {
            globalSetting([{ source: 'Link', pathOrUrl: 'https://example.com/mine.json' }]);
            // It picks none, and saves no Bundle.
            const quickPick = pick([]);
            sinon.stub(vscode.window, 'showSaveDialog').resolves(undefined);

            await command();

            const [item] = quickPick.secondCall.args[0] as vscode.QuickPickItem[];
            assert.match(item.label, /^mine\.json /);
            assert.doesNotMatch(`${item.label} ${item.description}`, /undefined/);
        });
    }

    test('an old Enum can have a value called version', async () => {
        write('versions.json', { version: { description: '' }, data: { description: '' } });
        await load({
            elementType: 'Enum',
            source: 'File',
            pathOrUrl: pathOrUrl('File', 'versions.json'),
        });
        const dataset = getScribeEnumHandler().getEnum('versions')!.getDataset();
        assert.deepStrictEqual(Array.from(dataset.keys()), ['version', 'data']);
        sinon.assert.notCalled(errors);
    });

    for (const [title, content] of [
        ['an unknown version', { version: 3, data: mechanics('reported', newAttributes) }],
        ['a version that is a text', { version: '2', data: mechanics('reported', newAttributes) }],
        ['a version without data', { version: 2 }],
        ['data that is no list of Mechanics', { version: 2, data: { reported: {} } }],
        ['an old file that is no list of Mechanics', { reported: {} }],
    ] as const) {
        test(`${title} is reported, and not guessed`, async () => {
            write('reported.json', content);
            write('besideit.json', mechanics('besideit', oldAttributes));
            await load(
                {
                    elementType: 'Mechanic',
                    source: 'File',
                    pathOrUrl: pathOrUrl('File', 'reported.json'),
                },
                {
                    elementType: 'Mechanic',
                    source: 'File',
                    pathOrUrl: pathOrUrl('File', 'besideit.json'),
                }
            );
            assert.strictEqual(loaded('reported'), undefined);
            assert.deepStrictEqual(loaded('besideit'), expected);
            sinon.assert.calledOnce(errors);
            assert.match(String(errors.firstCall.args[1]), /reported\.json/);
        });
    }

    for (const [shape, inShape] of [
        ['old', (data: unknown) => data],
        ['new', (data: unknown) => ({ version: 2, data })],
    ] as const) {
        test(`a Mechanic in the ${shape} shape can be without attributes`, async () => {
            const { attributes: _, ...without } = mechanics(`${shape}Without`, [])[0];
            write(
                `${shape}Without.json`,
                inShape([without, ...mechanics(`${shape}After`, newAttributes)])
            );
            await load({
                elementType: 'Mechanic',
                source: 'File',
                pathOrUrl: pathOrUrl('File', `${shape}Without.json`),
            });
            assert.deepStrictEqual(loaded(`${shape}Without`), []);
            assert.strictEqual(loaded(`${shape}After`)?.length, newAttributes.length);
            sinon.assert.notCalled(errors);
        });

        test(`a Mechanic in the ${shape} shape that cannot be read is reported`, async () => {
            const { name: _, ...unnamed } = mechanics('unnamed', [])[0];
            write('unnamed.json', inShape([unnamed]));
            const entry = {
                elementType: 'Mechanic',
                source: 'File',
                pathOrUrl: pathOrUrl('File', 'unnamed.json'),
            };
            await load(entry);
            sinon.assert.calledOnce(errors);
            assert.match(String(errors.firstCall.args[1]), /unnamed\.json/);
            // It is not reported again once it is not loaded any more.
            sinon.restore();
            errors = sinon.stub(getLogger(), 'error');
            await load();
            sinon.assert.notCalled(errors);
        });
    }

    test('an Enum with the name of an existing Enum adds its values to it', async () => {
        write('material.json', { version: 2, data: { GRASS: { description: '' } } });
        await load({
            elementType: 'Enum',
            source: 'File',
            pathOrUrl: pathOrUrl('File', 'material.json'),
        });
        const dataset = getScribeEnumHandler().getEnum('material')!.getDataset();
        assert.deepStrictEqual(Array.from(dataset.keys()), ['STONE', 'DIRT', 'GRASS']);
        sinon.assert.notCalled(errors);
    });

    test('an Enum with an unknown version is reported, and left out', async () => {
        write('unknownenum.json', { version: 3, data: enumValues([]) });
        await load({
            elementType: 'Enum',
            source: 'File',
            pathOrUrl: pathOrUrl('File', 'unknownenum.json'),
        });
        assert.strictEqual(getScribeEnumHandler().getEnum('unknownenum'), undefined);
        sinon.assert.calledOnce(errors);
        assert.match(String(errors.firstCall.args[1]), /unknownenum\.json/);
    });

    test('an Enum that cannot be read is reported, and adds nothing to the Enum of its name', async () => {
        // A name that is no list: the file parses, and reading the value's names fails.
        write('material.json', { version: 2, data: { GRASS: { name: 'b' } } });
        await load({
            elementType: 'Enum',
            source: 'File',
            pathOrUrl: pathOrUrl('File', 'material.json'),
        });
        const dataset = getScribeEnumHandler().getEnum('material')!.getDataset();
        assert.deepStrictEqual(Array.from(dataset.keys()), ['STONE', 'DIRT']);
        sinon.assert.calledOnce(errors);
        assert.match(String(errors.firstCall.args[1]), /material\.json/);
    });

    suite('an Enum at the name of a Composed Enum', () => {
        useShippedComposedEnums();

        /** The values of the Composed Enum `item` now, the built-in ones before a load. */
        function itemValues() {
            return getScribeEnumHandler().getEnum('item')!.getDataset();
        }

        for (const [shape, inShape] of [
            ['old', (data: unknown) => data],
            ['new', (data: unknown) => ({ version: 2, data })],
        ] as const) {
            test(`in the ${shape} shape, adds its values to it, with their descriptions`, async () => {
                const builtIn = [...itemValues().keys()];
                write('item.json', inShape({ MY_ITEM: { description: 'my item' } }));
                await load({
                    elementType: 'Enum',
                    source: 'File',
                    pathOrUrl: pathOrUrl('File', 'item.json'),
                });
                assert.deepStrictEqual([...itemValues().keys()], [...builtIn, 'MY_ITEM']);
                assert.strictEqual(itemValues().get('MY_ITEM')?.description, 'my item');
                assert.strictEqual(
                    composedEnumHoldsWord('item', 'MY_ITEM', { getNode: () => undefined }),
                    true
                );
                sinon.assert.notCalled(errors);
            });
        }

        test('replaces a value that a built-in part gives', async () => {
            const builtIn = [...itemValues().keys()];
            const [shared] = builtIn;
            write('item.json', { [shared]: { description: 'the custom one' } });
            await load({
                elementType: 'Enum',
                source: 'File',
                pathOrUrl: pathOrUrl('File', 'item.json'),
            });
            assert.deepStrictEqual([...itemValues().keys()], builtIn);
            assert.strictEqual(itemValues().get(shared)?.description, 'the custom one');
            sinon.assert.notCalled(errors);
        });
    });
});
