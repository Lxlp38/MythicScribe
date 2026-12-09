import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import { scanAllDocuments } from '../../../src/common/mythicnodes/utils/NodeEvents';
import { extensionSettings } from '../../../src/common/providers/configProvider';
import { nodeStore } from '../../../src/common/providers/nodeStoreProvider';
import { setSettings } from '../../../src/core/settings';
import { useShippedFileTypes } from '../../core/shippedDatasets';

// The test run has no workspace folder: the files of a temporary one stand in for what it finds.
suite('The scan of the workspace', () => {
    let folder: string;
    let mobs: string;

    suiteSetup(() => {
        useShippedFileTypes();
        setSettings(extensionSettings);
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        mobs = path.join(folder, 'MythicMobs', 'Mobs');
        fs.mkdirSync(mobs, { recursive: true });
    });

    suiteTeardown(() => fs.rmSync(folder, { recursive: true }));

    teardown(() => {
        sinon.restore();
        nodeStore.forgetAll();
    });

    /** A saved file of the Mobs folder, with the text. */
    function savedFile(name: string, text: string): vscode.Uri {
        const file = path.join(mobs, name);
        fs.writeFileSync(file, text);
        return vscode.Uri.file(file);
    }

    test('reads an open document with unsaved changes from the editor, and a closed file from the disk', async () => {
        const open = savedFile('open.yml', 'SavedMob:\n  Type: ZOMBIE\n');
        const closed = savedFile('closed.yml', '﻿ClosedMob:\n  Type: ZOMBIE\n');
        const document = await vscode.workspace.openTextDocument(open);
        const edit = new vscode.WorkspaceEdit();
        edit.replace(open, new vscode.Range(0, 0, 0, 'SavedMob'.length), 'UnsavedMob');
        await vscode.workspace.applyEdit(edit);
        assert.ok(document.isDirty);
        sinon.stub(vscode.workspace, 'findFiles').resolves([open, closed]);

        await scanAllDocuments();

        const names = nodeStore.nodesOf('mob').map(({ name }) => name.text);
        assert.deepStrictEqual(names.sort(), ['ClosedMob', 'UnsavedMob']);
    });
});
