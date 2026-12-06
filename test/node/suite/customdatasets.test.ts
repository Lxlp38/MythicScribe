import * as assert from 'assert';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import {
    loadCustomDatasets,
    removeCustomDataset,
} from '../../../src/common/datasets/customDatasets';
import { getScribeEnumHandler, onEnumLoaded } from '../../../src/common/datasets/ScribeEnum';
import {
    MythicAttribute,
    ScribeMechanicHandler,
} from '../../../src/common/datasets/ScribeMechanic';
import { getLogger } from '../../../src/common/providers/loggerProvider';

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
    });

    suiteTeardown(() => {
        server.close();
        fs.rmSync(folder, { recursive: true });
    });

    setup(() => {
        ScribeMechanicHandler.emptyDatasets();
        const handler = getScribeEnumHandler();
        handler.context.value = {} as vscode.ExtensionContext;
        handler.emptyDatasets();
        handler.initializeScriptedEnums();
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
        await loadCustomDatasets();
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
                const dataset = await found.waitForDataset();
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

    test('an old Enum can have a value called version', async () => {
        write('versions.json', { version: { description: '' }, data: { description: '' } });
        await load({
            elementType: 'Enum',
            source: 'File',
            pathOrUrl: pathOrUrl('File', 'versions.json'),
        });
        const dataset = await getScribeEnumHandler().getEnum('versions')!.waitForDataset();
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
        const expanded = new Promise<void>((resolve) => {
            const listener = onEnumLoaded((loadedEnum) => {
                if (loadedEnum === getScribeEnumHandler().getEnum('material')) {
                    listener.dispose();
                    resolve();
                }
            });
        });
        await load({
            elementType: 'Enum',
            source: 'File',
            pathOrUrl: pathOrUrl('File', 'material.json'),
        });
        await expanded;
        const dataset = getScribeEnumHandler().getEnum('material')!.getDataset();
        assert.deepStrictEqual(Array.from(dataset.keys()), ['STONE', 'DIRT', 'GRASS']);
        sinon.assert.notCalled(errors);
    });

    test('an Enum with an unknown version is reported, and is empty', async () => {
        write('unknownenum.json', { version: 3, data: enumValues([]) });
        await load({
            elementType: 'Enum',
            source: 'File',
            pathOrUrl: pathOrUrl('File', 'unknownenum.json'),
        });
        const dataset = await getScribeEnumHandler().getEnum('unknownenum')!.waitForDataset();
        assert.strictEqual(dataset.size, 0);
        sinon.assert.calledOnce(errors);
    });

    test('an Enum that cannot be read is reported, and stops no one waiting for it', async () => {
        // A name that is no list: the file parses, and reading the value's names fails.
        write('unreadableenum.json', { version: 2, data: { A: { name: 'b' } } });
        const announced = getScribeEnumHandler().enumCallback.register('unreadableenum');
        await load({
            elementType: 'Enum',
            source: 'File',
            pathOrUrl: pathOrUrl('File', 'unreadableenum.json'),
        });
        await getScribeEnumHandler().getEnum('unreadableenum')!.waitForDataset();
        // Placeholders wait on this callback: it runs with what loaded, by the time loading ends.
        const announcedEnum = await Promise.race([announced, Promise.resolve(undefined)]);
        assert.strictEqual(announcedEnum, getScribeEnumHandler().getEnum('unreadableenum'));
        assert.deepStrictEqual(Array.from(announcedEnum!.getDataset().keys()), ['A']);
        sinon.assert.calledOnce(errors);
        assert.match(String(errors.firstCall.args[1]), /unreadableenum\.json/);
    });
});
