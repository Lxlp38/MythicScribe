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
import { removeTestFolder } from '../removeTestFolder';

// The rules of the scan are tested in test/core/suite/workspacesync.test.ts. This checks that the
// extension wires a scan to its store, through VS Code's files and documents. The test run has no
// workspace folder: the files of a temporary one stand in for what it finds.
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

    suiteTeardown(() => removeTestFolder(folder));

    /** The documents a test edits, which it leaves with unsaved changes. */
    const edited: vscode.Uri[] = [];

    teardown(async () => {
        sinon.restore();
        nodeStore.forgetAll();
        // Reverted and closed, so that none stays open with unsaved changes after its folder is gone.
        for (const uri of edited.splice(0)) {
            await vscode.window.showTextDocument(uri);
            await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
        }
    });

    /** A saved file of the Mobs folder, with the text. */
    function savedFile(name: string, text: string): vscode.Uri {
        const file = path.join(mobs, name);
        fs.writeFileSync(file, text);
        return vscode.Uri.file(file);
    }

    /** Opens the file and changes its text, without saving it. */
    async function editWithoutSaving(file: vscode.Uri, text: string): Promise<vscode.TextDocument> {
        const document = await vscode.workspace.openTextDocument(file);
        if (!edited.some((uri) => uri.toString() === file.toString())) {
            edited.push(file);
        }
        const edit = new vscode.WorkspaceEdit();
        edit.replace(file, new vscode.Range(0, 0, document.lineCount, 0), text);
        await vscode.workspace.applyEdit(edit);
        assert.ok(document.isDirty);
        return document;
    }

    /** The names of the Mobs in the store. */
    function mobNames(): string[] {
        return nodeStore
            .nodesOf('mob')
            .map(({ name }) => name.text)
            .sort();
    }

    test('reads an open document with unsaved changes from the editor, and a closed file from the disk', async () => {
        const open = savedFile('open.yml', 'SavedMob:\n  Type: ZOMBIE\n');
        const closed = savedFile('closed.yml', '\uFEFFClosedMob:\n  Type: ZOMBIE\n');
        await editWithoutSaving(open, 'UnsavedMob:\n  Type: ZOMBIE\n');
        sinon.stub(vscode.workspace, 'findFiles').resolves([open, closed]);

        await scanAllDocuments();

        assert.deepStrictEqual(mobNames(), ['ClosedMob', 'UnsavedMob']);
    });
});
