import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import { loadDatasetsAndScan } from '../../../src/common/datasets/datasets';
import { whenDatasetsLoaded } from '../../../src/core/datasets/datasetLoader';
import { mobVariables } from '../../../src/core/datasets/schemaDatasets';
import { getLogger } from '../../../src/core/log';
import { getMobVariables } from '../../../src/core/schemas/actions/getMobVariables';
import { nodeStore } from '../../../src/common/providers/nodeStoreProvider';
import { readShippedFile } from '../../core/shippedDatasets';
import { removeTestFolder } from '../removeTestFolder';

// Each test file has its own copy of the extension's code: here, no Datasets have loaded yet.
suite('The first load of the Datasets', () => {
    let folder: string;

    suiteSetup(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        mobVariables.value = (context) => getMobVariables(context, nodeStore);
    });

    suiteTeardown(() => {
        removeTestFolder(folder);
    });

    teardown(() => sinon.restore());

    test('the Datasets are ready even when an error stops their first set', async function () {
        this.timeout(60000);
        const shipped = readShippedFile();
        const broken = {
            plugin: 'MythicMobs',
            class: 'Broken',
            name: ['brokenmechanic'],
            extends: 'nosuch:Foo',
            description: '',
            link: '',
            attributes: [],
        };
        const datasets = { ...shipped.datasets, 'mechanics/zzbroken.json': [broken] };
        fs.writeFileSync(
            path.join(folder, 'datasets-v3.json'),
            JSON.stringify({ ...shipped, datasets })
        );
        const context = {
            extensionUri: vscode.Uri.file(folder),
            globalStorageUri: vscode.Uri.file(path.join(folder, 'storage')),
        } as vscode.ExtensionContext;
        const errors = sinon.stub(getLogger(), 'error');
        await loadDatasetsAndScan(context);
        const ready = await Promise.race([
            whenDatasetsLoaded().then(() => true),
            new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 100)),
        ]);
        assert.ok(ready, 'the Datasets are not ready');
        assert.ok(errors.called, 'the error is not logged');
    });
});
