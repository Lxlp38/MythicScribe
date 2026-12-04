import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import { atlasDataNode } from '../../../src/common/datasets/AtlasNode';
import { setEdcsUri } from '../../../src/common/datasets/edcsUri';
import { ScribeCloneableFile } from '../../../src/common/datasets/ScribeCloneableFile';
import { AtlasFileNodeImpl } from '../../../src/common/datasets/types/AtlasNode';
import { ConfigProvider } from '../../../src/common/providers/configProvider';
import { getLogger } from '../../../src/common/providers/loggerProvider';
import { filesToUpdateProvider } from '../../../src/common/stateDataProvider';

const FILE = 'aitargets/MythicMobs.json';

suite('Cloned storage of the Datasets', () => {
    let storage: string;
    let fetched: sinon.SinonStub;
    let file: ScribeCloneableFile<unknown>;

    setup(() => {
        storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        const context = {
            extensionUri: vscode.extensions.getExtension('lxlp.mythicscribe')!.extensionUri,
            globalStorageUri: vscode.Uri.file(storage),
        } as vscode.ExtensionContext;
        setEdcsUri(context);
        sinon.stub(ConfigProvider.registry.generic, 'get').returns('GitHub');
        sinon.stub(getLogger(), 'error');
        fetched = sinon.stub(globalThis, 'fetch');
        filesToUpdateProvider.clear();
        filesToUpdateProvider.setDefault('isFineAsIs');
        file = new ScribeCloneableFile(context, atlasDataNode.getNode(FILE) as AtlasFileNodeImpl);
    });

    teardown(() => {
        sinon.restore();
        filesToUpdateProvider.clear();
        fs.rmSync(storage, { recursive: true });
    });

    function store(folder: string, content: unknown) {
        const target = path.join(storage, 'extensionDatasetsClonedStorage', folder, FILE);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, JSON.stringify(content));
    }

    test('a copy of the old files is not read', async () => {
        store('data', ['old']);
        fetched.resolves(new Response(JSON.stringify(['new'])));
        assert.deepStrictEqual(await file.get(), ['new']);
        assert.match(fetched.firstCall.args[0], /\/master\/+data-v2\/aitargets\/MythicMobs\.json$/);
    });

    test('a copy of the new files is read', async () => {
        store('data', ['old']);
        store('data-v2', ['new']);
        assert.deepStrictEqual(await file.get(), ['new']);
        sinon.assert.notCalled(fetched);
    });

    test('the bundled file is read when GitHub has none', async () => {
        store('data', ['old']);
        fetched.resolves(new Response('', { status: 404 }));
        const content = (await file.get()) as { attributes: object[] }[];
        assert.ok(content.some((mechanic) => mechanic.attributes.some((a) => 'codeType' in a)));
    });
});
