import * as assert from 'assert';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import {
    loadDatasetsAndDownloadNewer,
    loadDatasetsAndScan,
} from '../../../src/common/datasets/datasets';
import {
    parsePublishedDatasets,
    type PublishedDatasets,
    PUBLISHED_DATASETS_FILE,
} from '../../../src/core/datasets/publishedDatasets';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { extensionSettings } from '../../../src/common/providers/configProvider';
import { setSettings } from '../../../src/core/settings';

/** Where VS Code for the Web keeps the storage of each extension. */
const GLOBAL_STORAGE = vscode.Uri.parse('vscode-userdata:/User/globalStorage');

// The web build's own copy of the download (process.env.RUNTIME_ENV is 'web' in this bundle, so
// its Dataset host says it runs in the browser), with the setting GitHub, its default. GitHub is
// the network: fetch answers as raw.githubusercontent.com would.
suite('Newer data from GitHub, in the browser', () => {
    let extension: vscode.Extension<unknown>;
    let shipped: PublishedDatasets;
    /** The extension as installed, out of Test mode, with storage of its own. */
    let github: vscode.ExtensionContext;
    let fetching: sinon.SinonStub<Parameters<typeof fetch>, ReturnType<typeof fetch>>;

    suiteSetup(async () => {
        setSettings(extensionSettings);
        extension = vscode.extensions.getExtension('Lxlp.mythicscribe')!;
        const bundled = vscode.Uri.joinPath(extension.extensionUri, PUBLISHED_DATASETS_FILE);
        shipped = parsePublishedDatasets(
            new TextDecoder().decode(await vscode.workspace.fs.readFile(bundled))
        );
    });

    setup(() => {
        github = {
            extensionUri: extension.extensionUri,
            extensionMode: vscode.ExtensionMode.Production,
            // On the file system of the extension's own storage, next to it: in VS Code for the
            // Web that is vscode-userdata:/User/globalStorage/lxlp.mythicscribe.
            globalStorageUri: vscode.Uri.joinPath(
                GLOBAL_STORAGE,
                `${extension.id.toLowerCase()}-${Math.random().toString(36).slice(2)}`
            ),
            globalState: memento(),
        } as unknown as vscode.ExtensionContext;
        fetching = sinon.stub(globalThis, 'fetch');
        sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
    });

    teardown(() => sinon.restore());

    function memento(): vscode.Memento {
        const values = new Map<string, unknown>();
        return {
            keys: () => [...values.keys()],
            get: (key: string, fallback?: unknown) =>
                values.has(key) ? values.get(key) : fallback,
            update: (key: string, value: unknown) => {
                values.set(key, value);
                return Promise.resolve();
            },
        } as vscode.Memento;
    }

    /** Published datasets newer than the shipped ones, with one more Enum. */
    function newer(): Response {
        const text = JSON.stringify({
            ...shipped,
            build: shipped.build + 1,
            datasets: {
                ...shipped.datasets,
                'mythic/downloaded.json': { DOWNLOADED: { description: '' } },
            },
        });
        return new Response(text, { status: 200, headers: { ETag: '"first"' } });
    }

    function valuesOf(name: string) {
        return Array.from(getScribeEnumHandler().getEnum(name)?.getDataset().keys() ?? []);
    }

    test('the check for newer data sends no If-None-Match', async function () {
        this.timeout(60000);
        fetching.callsFake(() => Promise.resolve(newer()));
        await loadDatasetsAndDownloadNewer(github);
        await loadDatasetsAndScan(github);
        // On the desktop, this check would ask only for a file that changed since "first".
        await loadDatasetsAndDownloadNewer(github);
        assert.strictEqual(fetching.callCount, 2);
        const headers = new Headers(fetching.lastCall.args[1]?.headers);
        assert.strictEqual(headers.get('If-None-Match'), null);
    });

    test('a newer download is written to the storage, and used once the Datasets load again', async function () {
        this.timeout(60000);
        fetching.callsFake(() => Promise.resolve(newer()));
        await loadDatasetsAndDownloadNewer(github);
        assert.deepStrictEqual(valuesOf('downloaded'), [], 'the new data is used at once');
        const written = await vscode.workspace.fs.readFile(
            vscode.Uri.joinPath(github.globalStorageUri, PUBLISHED_DATASETS_FILE)
        );
        assert.strictEqual(
            parsePublishedDatasets(new TextDecoder().decode(written)).build,
            shipped.build + 1
        );
        await loadDatasetsAndScan(github);
        assert.deepStrictEqual(valuesOf('downloaded'), ['DOWNLOADED']);
    });
});
