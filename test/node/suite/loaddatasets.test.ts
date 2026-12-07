import * as assert from 'assert';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import { loadDatasets } from '../../../src/common/datasets/datasets';
import { getScribeEnumHandler } from '../../../src/common/datasets/ScribeEnum';
import { ScribeMechanicHandler } from '../../../src/common/datasets/ScribeMechanic';
import { getSchema, mobVariables } from '../../../src/common/datasets/schemaDatasets';
import { getFileType } from '../../../src/common/fileType';
import { ConfigProvider } from '../../../src/common/providers/configProvider';
import { getLogger } from '../../../src/common/providers/loggerProvider';
import { getMobVariables } from '../../../src/common/schemas/actions/getMobVariables';
import { readShippedFile, shippedDatasets, shippedFileTypes } from '../shippedDatasets';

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
            const file = request.url!.slice(1);
            setTimeout(
                () => response.end(fs.readFileSync(path.join(folder, file))),
                late.has(file) ? 1000 : 0
            );
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        context = {
            extensionUri: vscode.extensions.getExtension('Lxlp.mythicscribe')!.extensionUri,
            globalStorageUri: vscode.Uri.file(path.join(folder, 'storage')),
        } as vscode.ExtensionContext;
        mobVariables.value = getMobVariables;
    });

    suiteTeardown(() => {
        server.close();
        fs.rmSync(folder, { recursive: true });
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
        await loadDatasets(context);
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
        const first = loadDatasets(context);
        await asked;
        customDatasets = [];
        await Promise.all([first, loadDatasets(context)]);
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
            await loadDatasets(context);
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
        await loadDatasets(context);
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
            await loadDatasets(context);
        });

        test('a Dataset that only the file has loads', async function () {
            this.timeout(60000);
            const onlyHere = { ONLYHERE: { description: '' } };
            await loadDatasets(withDatasets({ 'mythic/onlyhere.json': onlyHere }));
            assert.deepStrictEqual(valuesOf('onlyhere'), ['ONLYHERE']);
            assert.ok(valuesOf('material').includes('STONE'), 'material has no STONE');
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
            test(`a file ${what} is not read, and the Custom datasets still load`, async function () {
                this.timeout(60000);
                const enumFile = { version: 2, data: { GOOD: { description: '' } } };
                write('unreadable/goodenum.json', enumFile);
                customDatasets = [customDataset('Enum', 'File', 'unreadable/goodenum.json')];
                const errors = sinon.stub(getLogger(), 'error');
                await loadDatasets(withPublishedDatasets(text()));
                assert.deepStrictEqual(valuesOf('material'), []);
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
            await loadDatasets(context);
        });

        test('latest is the newest Minecraft version of the data', async function () {
            this.timeout(60000);
            give({ minecraftVersion: 'latest' });
            await loadDatasets(withLists({ 'minecraftversions.json': ['1.20.1'] }));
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
            await loadDatasets(withLists({ 'minecraftversions.json': versions }));
            assert.ok(!updated.includes('minecraftVersion'), 'the setting was reset');
        });

        test('a file type that only the data has is found with the regex made from the data', async function () {
            this.timeout(60000);
            const golem = { title: 'Golem', plugin: 'MythicMobs', folder: 'Golems', schema: 'mob' };
            const fileTypes = { ...shippedFileTypes(), golem };
            await loadDatasets(withLists({ 'filetypes.json': fileTypes }));
            const uri = vscode.Uri.file(path.join(folder, 'MythicMobs', 'Golems', 'big.yml'));
            const type = getFileType(uri);
            assert.strictEqual(type?.key, 'golem');
            assert.strictEqual(type.schema, getSchema('mob'));
        });
    });
});
