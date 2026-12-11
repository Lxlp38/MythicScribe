import * as assert from 'assert';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import {
    loadDatasetsAndScan,
    loadDatasetsAndDownloadNewer,
} from '../../../src/common/datasets/datasets';
import { deleteLeftoverStorage } from '../../../src/core/datasets/datasetCopies';
import {
    DATASET_CATALOG_FALLBACK_URL,
    DATASET_CATALOG_URL,
} from '../../../src/core/datasets/datasetCatalog';
import { datasetHostOf } from '../../../src/common/datasets/extensionDatasetHost';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { getSchema, mobVariables } from '../../../src/core/datasets/schemaDatasets';
import { PUBLISHED_DATASETS_URL } from '../../../src/core/datasets/publishedDatasets';
import { getFileType } from '../../../src/core/fileType';
import { ConfigProvider, extensionSettings } from '../../../src/common/providers/configProvider';
import { setSettings } from '../../../src/core/settings';
import { getLogger } from '../../../src/core/log';
import { getMobVariables } from '../../../src/core/schemas/actions/getMobVariables';
import { nodeStore } from '../../../src/common/providers/nodeStoreProvider';
import { readShippedFile, shippedDatasets, shippedFileTypes } from '../../core/shippedDatasets';
import { removeTestFolder } from '../removeTestFolder';

// The built-in Datasets are those the extension ships with; the Custom datasets are written here.
suite('Loading the Datasets', () => {
    let folder: string;
    let server: http.Server;
    let context: vscode.ExtensionContext;
    let customDatasets: unknown[];
    /** Settings of MythicScribe that a test gives, in place of the user's. */
    let settings: Record<string, unknown>;
    /** The settings of MythicScribe that the extension changed. */
    let updated: string[];
    /** The files that the server sends late, after the other files are read. */
    let late: Set<string>;
    /** Called when the server is asked for a file. */
    let onRequest: () => void;

    suiteSetup(async () => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        server = http.createServer((request, response) => {
            onRequest();
            // Only a file written in the folder is sent: the path is that of the file found, never
            // one built from the request.
            const file = fs
                .readdirSync(folder, { recursive: true, encoding: 'utf8' })
                .map((name) => name.split(path.sep).join('/'))
                .find((name) => name === request.url!.slice(1));
            if (file === undefined) {
                response.statusCode = 404;
                response.end();
                return;
            }
            const served = path.join(folder, file);
            setTimeout(() => response.end(fs.readFileSync(served)), late.has(file) ? 1000 : 0);
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        context = {
            extensionUri: vscode.extensions.getExtension('Lxlp.mythicscribe')!.extensionUri,
            globalStorageUri: vscode.Uri.file(path.join(folder, 'storage')),
        } as vscode.ExtensionContext;
        mobVariables.value = (context) => getMobVariables(context, nodeStore);
        setSettings(extensionSettings);
    });

    suiteTeardown(() => {
        server.close();
        removeTestFolder(folder);
    });

    setup(() => {
        customDatasets = [];
        settings = {};
        updated = [];
        late = new Set();
        onRequest = () => undefined;
        const getConfiguration = vscode.workspace.getConfiguration;
        sinon.stub(vscode.workspace, 'getConfiguration').callsFake((section, scope) => {
            const config = getConfiguration(section, scope);
            if (section !== 'MythicScribe') {
                return config;
            }
            return {
                get: (key: string, fallback?: unknown) => {
                    if (key === 'customDatasets') {
                        return customDatasets;
                    }
                    return key in settings ? settings[key] : config.get(key, fallback);
                },
                has: (key: string) => config.has(key),
                inspect: (key: string) => config.inspect(key),
                update: (...args: Parameters<vscode.WorkspaceConfiguration['update']>) => {
                    updated.push(args[0]);
                    return args[0] in settings ? Promise.resolve() : config.update(...args);
                },
            } as vscode.WorkspaceConfiguration;
        });
    });

    teardown(() => sinon.restore());

    function write(name: string, content: unknown) {
        fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
        fs.writeFileSync(path.join(folder, name), JSON.stringify(content));
    }

    function customDataset(elementType: string, source: string, name: string) {
        const pathOrUrl =
            source === 'File'
                ? vscode.Uri.file(path.join(folder, name)).toString()
                : `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}`;
        return { elementType, source, pathOrUrl };
    }

    function mechanics(name: string, attributes: unknown[] = [], description = '') {
        return {
            version: 2,
            data: [
                {
                    plugin: 'MythicMobs',
                    class: name,
                    name: [name],
                    description,
                    link: '',
                    attributes,
                },
            ],
        };
    }

    function getMechanic(name: string) {
        return ScribeMechanicHandler.registry.mechanic.getMechanicByName(name);
    }

    function valuesOf(name: string) {
        return Array.from(getScribeEnumHandler().getEnum(name)?.getDataset().keys() ?? []);
    }

    test('no reader sees Mechanics without the Enums of their attributes', async function () {
        this.timeout(60000);
        write('readers/lateenum.json', { version: 2, data: { FIRST: { description: '' } } });
        write(
            'readers/readers.json',
            mechanics('readersmechanic', [
                {
                    name: ['value'],
                    type: 'enum',
                    enum: 'lateenum',
                    description: '',
                    default_value: '',
                },
            ])
        );
        late.add('readers/lateenum.json');
        customDatasets = [
            customDataset('Enum', 'Link', 'readers/lateenum.json'),
            customDataset('Mechanic', 'File', 'readers/readers.json'),
        ];
        const seen: string[] = [];
        const look = () => {
            const attribute = getMechanic('readersmechanic')?.getAttributeByName('value');
            if (attribute) {
                seen.push(Array.from(attribute.enum?.getDataset().keys() ?? []).join());
            }
        };
        const looking = setInterval(look, 1);
        await loadDatasetsAndScan(context);
        clearInterval(looking);
        look();
        assert.deepStrictEqual(new Set(seen), new Set(['FIRST']));
    });

    test('a reload leaves nothing of the old set, even when the old load ends last', async function () {
        this.timeout(60000);
        write('reload/material.json', { version: 2, data: { LEFTOVER: { description: '' } } });
        write('reload/leftover.json', mechanics('leftovermechanic'));
        late.add('reload/material.json');
        late.add('reload/leftover.json');
        customDatasets = [
            customDataset('Enum', 'Link', 'reload/material.json'),
            customDataset('Mechanic', 'Link', 'reload/leftover.json'),
        ];
        const asked = new Promise<void>((resolve) => (onRequest = resolve));
        const first = loadDatasetsAndScan(context);
        await asked;
        customDatasets = [];
        await Promise.all([first, loadDatasetsAndScan(context)]);
        assert.ok(valuesOf('material').includes('STONE'), 'material has no STONE');
        assert.ok(!valuesOf('material').includes('LEFTOVER'), 'material has the old LEFTOVER');
        assert.strictEqual(getMechanic('leftovermechanic'), undefined);
    });

    for (const source of ['File', 'Link']) {
        test(`a Custom dataset from a ${source} wins over a built-in one of the same name`, async function () {
            this.timeout(60000);
            write(`${source}/material.json`, {
                version: 2,
                data: { STONE: { description: 'the Custom STONE' } },
            });
            write(`${source}/message.json`, mechanics('message', [], 'the Custom message'));
            late.add(`${source}/material.json`);
            late.add(`${source}/message.json`);
            customDatasets = [
                customDataset('Enum', source, `${source}/material.json`),
                customDataset('Mechanic', source, `${source}/message.json`),
            ];
            await loadDatasetsAndScan(context);
            const material = getScribeEnumHandler().getEnum('material')!.getDataset();
            assert.strictEqual(material.get('STONE')?.description, 'the Custom STONE');
            assert.ok(material.has('DIRT'), 'the built-in values are gone');
            assert.strictEqual(getMechanic('message')?.description, 'the Custom message');
            const offered = ScribeMechanicHandler.registry.mechanic.mechanicCompletions
                .filter(({ label }) => label === 'message')
                .map(({ detail }) => detail);
            assert.deepStrictEqual(offered, ['the Custom message']);
        });
    }

    test('a Custom dataset that fails is skipped and logged, and the others load', async function () {
        this.timeout(60000);
        // A name that is no list, an unknown version, and a Mechanic without names.
        write('failing/brokenenum.json', { version: 2, data: { A: { name: 'b' } } });
        write('failing/unknownversion.json', { ...mechanics('unknownversion'), version: 3 });
        const unnamed = { plugin: 'MythicMobs', class: 'Unnamed', description: '', link: '' };
        write('failing/halfread.json', {
            version: 2,
            data: [...mechanics('halfreadmechanic').data, unnamed],
        });
        write('failing/goodenum.json', { version: 2, data: { GOOD: { description: '' } } });
        write('failing/good.json', mechanics('goodmechanic'));
        customDatasets = [
            customDataset('Enum', 'File', 'failing/brokenenum.json'),
            customDataset('Mechanic', 'File', 'failing/unknownversion.json'),
            customDataset('Mechanic', 'File', 'failing/halfread.json'),
            customDataset('Enum', 'File', 'failing/goodenum.json'),
            customDataset('Mechanic', 'File', 'failing/good.json'),
        ];
        const errors = sinon.stub(getLogger(), 'error');
        await loadDatasetsAndScan(context);
        assert.strictEqual(getScribeEnumHandler().getEnum('brokenenum'), undefined);
        assert.strictEqual(getMechanic('unknownversion'), undefined);
        assert.strictEqual(getMechanic('halfreadmechanic'), undefined);
        assert.deepStrictEqual(valuesOf('goodenum'), ['GOOD']);
        assert.ok(getMechanic('goodmechanic'), 'goodmechanic did not load');
        const logged = errors.getCalls().map((call) => String(call.args[1]));
        for (const file of ['brokenenum.json', 'unknownversion.json', 'halfread.json']) {
            assert.ok(
                logged.some((message) => message.includes(file)),
                `${file} is not in ${logged.join('\n')}`
            );
        }
    });

    test('a Custom Mechanic that extends one of an unknown registry is skipped and logged, and the others load', async function () {
        this.timeout(60000);
        const unknown = { ...mechanics('unknownregistry').data[0], extends: 'nosuch:Foo' };
        write('unknownregistry/unknown.json', { version: 2, data: [unknown] });
        write('unknownregistry/good.json', mechanics('goodmechanic'));
        customDatasets = [
            customDataset('Mechanic', 'File', 'unknownregistry/unknown.json'),
            customDataset('Mechanic', 'File', 'unknownregistry/good.json'),
        ];
        const errors = sinon.stub(getLogger(), 'error');
        await loadDatasetsAndScan(context);
        assert.strictEqual(getMechanic('unknownregistry'), undefined);
        assert.ok(getMechanic('goodmechanic'), 'goodmechanic did not load');
        assert.ok(getMechanic('message'), 'the built-in Mechanic message is gone');
        const logged = errors.getCalls().map((call) => String(call.args[1]));
        assert.ok(
            logged.some((message) => message.includes('unknown.json')),
            `unknown.json is not in ${logged.join('\n')}`
        );
    });

    /** An extension that ships this text as its Published datasets. */
    function withPublishedDatasets(text: string): vscode.ExtensionContext {
        const root = path.join(folder, 'extension');
        fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(path.join(root, 'datasets-v3.json'), text);
        return { ...context, extensionUri: vscode.Uri.file(root) };
    }

    /** An extension that ships the same Published datasets, with these Datasets changed. */
    function withDatasets(datasets: Record<string, unknown>): vscode.ExtensionContext {
        const file = readShippedFile();
        const changed = { ...file, datasets: { ...file.datasets, ...datasets } };
        return withPublishedDatasets(JSON.stringify(changed));
    }

    suite('the Published datasets', () => {
        teardown(async function () {
            this.timeout(60000);
            await loadDatasetsAndScan(context);
        });

        test('a Dataset that only the file has loads', async function () {
            this.timeout(60000);
            const onlyHere = { ONLYHERE: { description: '' } };
            await loadDatasetsAndScan(withDatasets({ 'mythic/onlyhere.json': onlyHere }));
            assert.deepStrictEqual(valuesOf('onlyhere'), ['ONLYHERE']);
            assert.ok(valuesOf('material').includes('STONE'), 'material has no STONE');
        });

        test('an error while the new set is built leaves the old set in use, and is logged', async function () {
            this.timeout(60000);
            const golem = { title: 'Golem', plugin: 'MythicMobs', folder: 'Golems', schema: 'mob' };
            const broken = {
                plugin: 'MythicMobs',
                class: 'Broken',
                name: ['brokenmechanic'],
                extends: 'nosuch:Foo',
                description: '',
                link: '',
                attributes: [],
            };
            const errors = sinon.stub(getLogger(), 'error');
            await loadDatasetsAndScan(
                withDatasets({
                    'mythic/onlyhere.json': { ONLYHERE: { description: '' } },
                    'mechanics/zzbroken.json': [broken],
                    'meta/filetypes.json': { ...shippedFileTypes(), golem },
                })
            );
            assert.deepStrictEqual(valuesOf('onlyhere'), [], 'the Enums of the new set are used');
            assert.strictEqual(getMechanic('brokenmechanic'), undefined);
            assert.ok(getMechanic('message'), 'the built-in Mechanic message is gone');
            assert.ok(Object.keys(getSchema('mob')).length > 0, 'the Schema mob is empty');
            const uri = vscode.Uri.file(
                path.join(folder, 'MythicMobs', 'Golems', 'big.yml')
            ).toString();
            assert.notStrictEqual(getFileType(uri)?.key, 'golem', 'the new file types are used');
            assert.ok(errors.called, 'the error is not logged');
        });

        const unreadable: [string, () => string][] = [
            ['of another shape', () => JSON.stringify({ ...readShippedFile(), shape: 2 })],
            [
                'without a build number',
                () => JSON.stringify({ ...readShippedFile(), build: 'one' }),
            ],
            ['that is not whole', () => '{"shape": 3, "build": 1, "datasets": {'],
        ];
        for (const [what, text] of unreadable) {
            test(`a file ${what} does not replace the built-in Datasets in use, and the Custom datasets still load`, async function () {
                this.timeout(60000);
                const enumFile = { version: 2, data: { GOOD: { description: '' } } };
                write('unreadable/goodenum.json', enumFile);
                customDatasets = [customDataset('Enum', 'File', 'unreadable/goodenum.json')];
                const errors = sinon.stub(getLogger(), 'error');
                await loadDatasetsAndScan(withPublishedDatasets(text()));
                assert.ok(valuesOf('material').includes('STONE'), 'material has no STONE');
                assert.ok(getMechanic('message'), 'the built-in Mechanic message is gone');
                assert.deepStrictEqual(valuesOf('goodenum'), ['GOOD']);
                const logged = errors.getCalls().map((call) => String(call.args[1]));
                assert.ok(
                    logged.some((message) => message.includes('datasets-v3.json')),
                    `datasets-v3.json is not in ${logged.join(', ')}`
                );
            });
        }
    });

    suite('the lists of the data', () => {
        /** An extension that ships the same Datasets, but for these lists of `meta`. */
        function withLists(lists: Record<string, unknown>): vscode.ExtensionContext {
            return withDatasets(
                Object.fromEntries(
                    Object.entries(lists).map(([name, list]) => [`meta/${name}`, list])
                )
            );
        }

        function give(given: Record<string, unknown>) {
            settings = given;
            ConfigProvider.registry.generic.reset();
        }

        teardown(async function () {
            this.timeout(60000);
            give({});
            await loadDatasetsAndScan(context);
        });

        test('latest is the newest Minecraft version of the data', async function () {
            this.timeout(60000);
            give({ minecraftVersion: 'latest' });
            await loadDatasetsAndScan(withLists({ 'minecraftversions.json': ['1.20.1'] }));
            assert.ok(valuesOf('material').includes('STONE'), 'material has no STONE');
            assert.ok(
                !valuesOf('material').includes('PALE_OAK_LOG'),
                'material is of a version newer than 1.20.1'
            );
        });

        test('a Minecraft version that only the data has is kept', async function () {
            this.timeout(60000);
            give({ minecraftVersion: '99.1' });
            const versions = [
                '99.1',
                ...shippedDatasets().list<string>('meta/minecraftversions.json'),
            ];
            await loadDatasetsAndScan(withLists({ 'minecraftversions.json': versions }));
            assert.ok(!updated.includes('minecraftVersion'), 'the setting was reset');
        });

        test('a file type that only the data has is found with the regex made from the data', async function () {
            this.timeout(60000);
            const golem = { title: 'Golem', plugin: 'MythicMobs', folder: 'Golems', schema: 'mob' };
            const fileTypes = { ...shippedFileTypes(), golem };
            await loadDatasetsAndScan(withLists({ 'filetypes.json': fileTypes }));
            const uri = vscode.Uri.file(
                path.join(folder, 'MythicMobs', 'Golems', 'big.yml')
            ).toString();
            const type = getFileType(uri);
            assert.strictEqual(type?.key, 'golem');
            assert.strictEqual(type.schema, getSchema('mob'));
        });
    });

    // GitHub is the network: fetch answers as raw.githubusercontent.com would.
    suite('newer data from GitHub', () => {
        let shipped: ReturnType<typeof readShippedFile>;
        /** The extension as installed, with the setting GitHub and its own storage. */
        let github: vscode.ExtensionContext;
        let fetching: sinon.SinonStub<Parameters<typeof fetch>, ReturnType<typeof fetch>>;
        let offers: sinon.SinonStub;

        suiteSetup(() => {
            shipped = readShippedFile();
        });

        setup(() => {
            settings = { datasetSource: 'GitHub' };
            ConfigProvider.registry.generic.reset();
            const storage = fs.mkdtempSync(path.join(folder, 'storage-'));
            github = {
                ...context,
                extensionMode: vscode.ExtensionMode.Production,
                globalStorageUri: vscode.Uri.file(storage),
                globalState: memento(),
            } as vscode.ExtensionContext;
            fetching = sinon.stub(globalThis, 'fetch');
            offers = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
        });

        teardown(async function () {
            this.timeout(60000);
            settings = {};
            ConfigProvider.registry.generic.reset();
            await loadDatasetsAndScan(context);
        });

        function memento(): vscode.Memento {
            const values = new Map<string, unknown>();
            return {
                keys: () => [...values.keys()],
                get: (key: string, fallback?: unknown) =>
                    values.has(key) ? values.get(key) : fallback,
                update: (key: string, value: unknown) => {
                    if (value === undefined) {
                        values.delete(key);
                    } else {
                        values.set(key, value);
                    }
                    return Promise.resolve();
                },
            } as vscode.Memento;
        }

        /** The text of Published datasets of this build: the shipped ones, with these Datasets. */
        function published(build: number, datasets: Record<string, unknown> = {}): string {
            return JSON.stringify({
                ...shipped,
                build,
                datasets: { ...shipped.datasets, ...datasets },
            });
        }

        function sent(text: string, etag = '"first"'): Response {
            return new Response(text, { status: 200, headers: { ETag: etag } });
        }

        const downloaded = { 'mythic/downloaded.json': { DOWNLOADED: { description: '' } } };

        function offered(): boolean {
            return offers.getCalls().some((call) => call.args.includes('Reload now'));
        }

        test('newer data is offered, and used once the Datasets are loaded again', async function () {
            this.timeout(60000);
            fetching.resolves(sent(published(shipped.build + 1, downloaded)));
            await loadDatasetsAndDownloadNewer(github);
            assert.deepStrictEqual(valuesOf('downloaded'), [], 'the new data is used at once');
            assert.ok(offered(), 'Reload now is not offered');
            await loadDatasetsAndScan(github);
            assert.deepStrictEqual(valuesOf('downloaded'), ['DOWNLOADED']);
        });

        test('nothing is downloaded with Local, or in Test mode', async function () {
            this.timeout(60000);
            fetching.resolves(sent(published(shipped.build + 1, downloaded)));
            settings = { datasetSource: 'Local' };
            ConfigProvider.registry.generic.reset();
            await loadDatasetsAndDownloadNewer(github);
            settings = { datasetSource: 'GitHub' };
            ConfigProvider.registry.generic.reset();
            await loadDatasetsAndDownloadNewer({
                ...github,
                extensionMode: vscode.ExtensionMode.Test,
            } as vscode.ExtensionContext);
            assert.strictEqual(fetching.callCount, 0);
            assert.ok(!offered(), 'Reload now is offered');
        });

        test('the load at startup asks nothing of the Dataset catalog', async function () {
            this.timeout(60000);
            fetching.resolves(sent(published(shipped.build + 1, downloaded)));
            // As activate does.
            await loadDatasetsAndDownloadNewer(github);
            const asked = fetching.getCalls().map((call) => String(call.args[0]));
            assert.ok(asked.includes(PUBLISHED_DATASETS_URL), `asked: ${asked.join(', ')}`);
            for (const url of [DATASET_CATALOG_URL, DATASET_CATALOG_FALLBACK_URL]) {
                assert.ok(!asked.includes(url), `${url} was asked at startup`);
            }
        });

        test('a file that has not changed is not sent again', async function () {
            this.timeout(60000);
            fetching.resolves(sent(published(shipped.build + 1, downloaded), '"first"'));
            await loadDatasetsAndDownloadNewer(github);
            await loadDatasetsAndScan(github);
            offers.resetHistory();
            fetching.resolves(new Response(null, { status: 304 }));
            await loadDatasetsAndDownloadNewer(github);
            const headers = new Headers(fetching.lastCall.args[1]?.headers);
            assert.strictEqual(headers.get('If-None-Match'), '"first"');
            assert.ok(!offered(), 'Reload now is offered');
            assert.deepStrictEqual(valuesOf('downloaded'), ['DOWNLOADED']);
        });

        const failures: [string, () => Promise<Response>][] = [
            ['offline', () => Promise.reject(new TypeError('fetch failed'))],
            ['404', () => Promise.resolve(new Response('404: Not Found', { status: 404 }))],
            ['429', () => Promise.resolve(new Response('', { status: 429 }))],
            [
                'half a file',
                () => Promise.resolve(sent(published(shipped.build + 2).slice(0, 100_000))),
            ],
            ['wrong JSON', () => Promise.resolve(sent('<html>Rate limited</html>'))],
            [
                'a wrong shape number',
                () => Promise.resolve(sent(JSON.stringify({ ...shipped, shape: 4, build: 99 }))),
            ],
        ];
        for (const [failure, answer] of failures) {
            test(`${failure} keeps the earlier copy, and is logged`, async function () {
                this.timeout(60000);
                fetching.resolves(sent(published(shipped.build + 1, downloaded)));
                await loadDatasetsAndDownloadNewer(github);
                await loadDatasetsAndScan(github);
                offers.resetHistory();
                fetching.callsFake(answer);
                const errors = sinon.stub(getLogger(), 'error');
                await loadDatasetsAndDownloadNewer(github);
                await loadDatasetsAndScan(github);
                assert.deepStrictEqual(valuesOf('downloaded'), ['DOWNLOADED']);
                assert.ok(!offered(), 'Reload now is offered');
                const logged = errors.getCalls().map((call) => String(call.args[1]));
                assert.ok(
                    logged.some((message) => message.includes(PUBLISHED_DATASETS_URL)),
                    `the download is not in ${logged.join(', ')}`
                );
            });
        }

        test('an extension update with newer bundled data uses that', async function () {
            this.timeout(60000);
            fetching.resolves(sent(published(shipped.build + 1, downloaded)));
            await loadDatasetsAndDownloadNewer(github);
            const bundled = { 'mythic/bundled.json': { BUNDLED: { description: '' } } };
            const newer = withPublishedDatasets(published(shipped.build + 2, bundled));
            await loadDatasetsAndScan({ ...github, extensionUri: newer.extensionUri });
            assert.deepStrictEqual(valuesOf('bundled'), ['BUNDLED']);
            assert.deepStrictEqual(valuesOf('downloaded'), []);
        });

        test('a Downloaded copy that cannot be read counts as missing', async function () {
            this.timeout(60000);
            const copy = path.join(github.globalStorageUri.fsPath, 'datasets-v3.json');
            fs.writeFileSync(copy, published(shipped.build + 1, downloaded).slice(0, 100_000));
            sinon.stub(getLogger(), 'error');
            await loadDatasetsAndScan(github);
            assert.ok(valuesOf('material').includes('STONE'), 'material has no STONE');
        });

        test('loading again applies the file types and Minecraft versions of new data', async function () {
            this.timeout(60000);
            const golem = { title: 'Golem', plugin: 'MythicMobs', folder: 'Golems', schema: 'mob' };
            const versions = [
                '99.1',
                ...shippedDatasets().list<string>('meta/minecraftversions.json'),
            ];
            settings = { ...settings, minecraftVersion: '99.1' };
            ConfigProvider.registry.generic.reset();
            fetching.resolves(
                sent(
                    published(shipped.build + 1, {
                        'meta/filetypes.json': { ...shippedFileTypes(), golem },
                        'meta/minecraftversions.json': versions,
                    })
                )
            );
            await loadDatasetsAndDownloadNewer(github);
            updated = [];
            await loadDatasetsAndScan(github);
            const uri = vscode.Uri.file(
                path.join(folder, 'MythicMobs', 'Golems', 'big.yml')
            ).toString();
            assert.strictEqual(getFileType(uri)?.key, 'golem');
            assert.ok(!updated.includes('minecraftVersion'), 'the setting was reset');
        });

        test('the storage of earlier versions is deleted', async function () {
            const cloned = path.join(
                github.globalStorageUri.fsPath,
                'extensionDatasetsClonedStorage'
            );
            fs.mkdirSync(path.join(cloned, 'data-v2'), { recursive: true });
            fs.writeFileSync(path.join(cloned, 'data-v2', 'atlas.json'), '{}');
            const keys = [
                'latestDataV2CommitHash',
                'savedDataV2CommitHash',
                'latestCommitHash',
                'savedCommitHash',
            ];
            for (const key of keys) {
                await github.globalState.update(key, 'abc');
            }
            await github.globalState.update('extensionVersion', '1.7.8');
            await deleteLeftoverStorage(datasetHostOf(github));
            assert.ok(!fs.existsSync(cloned), 'the cloned storage is still there');
            assert.deepStrictEqual(github.globalState.keys(), ['extensionVersion']);
        });

        test('a download that a crash left half written is deleted, but not one still being written', async function () {
            const storage = github.globalStorageUri.fsPath;
            const left = path.join(storage, 'datasets-v3.json.1700000000000-abc.part');
            const writing = path.join(storage, 'datasets-v3.json.1800000000000-def.part');
            fs.writeFileSync(left, '{"shape": 3');
            fs.writeFileSync(writing, '{"shape": 3');
            const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
            fs.utimesSync(left, twoHoursAgo, twoHoursAgo);
            await deleteLeftoverStorage(datasetHostOf(github));
            assert.ok(!fs.existsSync(left), 'the part that a crash left is still there');
            assert.ok(fs.existsSync(writing), 'the part still being written is gone');
        });

        test('the storage is cleaned when it does not exist yet', async function () {
            removeTestFolder(github.globalStorageUri.fsPath);
            await assert.doesNotReject(deleteLeftoverStorage(datasetHostOf(github)));
        });
    });
});
