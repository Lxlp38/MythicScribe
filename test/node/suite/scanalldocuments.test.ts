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

    /** While the scan reads the file from the disk, waits for `during` to finish first. */
    function whileReading(file: vscode.Uri, during: () => Promise<void>): void {
        const fileSystem = vscode.workspace.fs;
        sinon.stub(vscode.workspace, 'fs').get(() => ({
            ...fileSystem,
            readFile: async (uri: vscode.Uri) => {
                if (uri.toString() === file.toString()) {
                    await during();
                }
                return fileSystem.readFile(uri);
            },
        }));
    }

    /** The names of the Mobs in the store. */
    function mobNames(): string[] {
        return nodeStore
            .nodesOf('mob')
            .map(({ name }) => name.text)
            .sort();
    }

    test('reads an open document with unsaved changes from the editor, and a closed file with a BOM from the disk', async () => {
        const open = savedFile('open.yml', 'SavedMob:\n  Type: ZOMBIE\n');
        const closed = savedFile('closed.yml', '\uFEFFClosedMob:\n  Type: ZOMBIE\n');
        await editWithoutSaving(open, 'UnsavedMob:\n  Type: ZOMBIE\n');
        sinon.stub(vscode.workspace, 'findFiles').resolves([open, closed]);

        await scanAllDocuments();

        assert.deepStrictEqual(mobNames(), ['ClosedMob', 'UnsavedMob']);
    });

    test('reads the text that an open document has once every file is read', async () => {
        const open = savedFile('typing.yml', 'SavedMob:\n  Type: ZOMBIE\n');
        const slow = savedFile('slow.yml', 'SlowMob:\n  Type: ZOMBIE\n');
        await editWithoutSaving(open, 'TypedMob:\n  Type: ZOMBIE\n');
        whileReading(slow, async () => {
            await editWithoutSaving(open, 'LaterMob:\n  Type: ZOMBIE\n');
        });
        sinon.stub(vscode.workspace, 'findFiles').resolves([open, slow]);

        await scanAllDocuments();

        assert.deepStrictEqual(mobNames(), ['LaterMob', 'SlowMob']);
    });

    test('reads from the editor a document opened and edited during the scan', async () => {
        const opened = savedFile('opened.yml', 'SavedMob:\n  Type: ZOMBIE\n');
        const slow = savedFile('slow.yml', 'SlowMob:\n  Type: ZOMBIE\n');
        whileReading(slow, async () => {
            await editWithoutSaving(opened, 'OpenedMob:\n  Type: ZOMBIE\n');
        });
        sinon.stub(vscode.workspace, 'findFiles').resolves([opened, slow]);

        await scanAllDocuments();

        assert.deepStrictEqual(mobNames(), ['OpenedMob', 'SlowMob']);
    });

    // VS Code tells of a closed document late: a fake one closes at the moment the test says.
    test('reads from the disk a document closed without saving during the scan', async () => {
        const open = savedFile('discarded.yml', 'SavedMob:\n  Type: ZOMBIE\n');
        const slow = savedFile('slow.yml', 'SlowMob:\n  Type: ZOMBIE\n');
        const discarded = {
            uri: open,
            isClosed: false,
            getText: () => 'DiscardedMob:\n  Type: ZOMBIE\n',
        };
        sinon.stub(vscode.workspace, 'textDocuments').get(() => [discarded]);
        whileReading(slow, async () => {
            discarded.isClosed = true;
        });
        sinon.stub(vscode.workspace, 'findFiles').resolves([open, slow]);

        await scanAllDocuments();

        assert.deepStrictEqual(mobNames(), ['SavedMob', 'SlowMob']);
    });

    test('where paths ignore case, reads an open document whose path is cased otherwise', async function () {
        if (process.platform !== 'win32' && process.platform !== 'darwin') {
            this.skip();
        }
        const found = savedFile('cased.yml', 'SavedMob:\n  Type: ZOMBIE\n');
        const document = await editWithoutSaving(
            vscode.Uri.file(path.join(mobs, 'CASED.yml')),
            'UnsavedMob:\n  Type: ZOMBIE\n'
        );
        sinon.stub(vscode.workspace, 'findFiles').resolves([found]);

        await scanAllDocuments();

        // Under the document's URI, as the edits to it read it again.
        const nodes = nodeStore.nodesOf('mob').map(({ name, uri }) => [name.text, uri]);
        assert.deepStrictEqual(nodes, [['UnsavedMob', document.uri.toString()]]);
    });

    test('reads a closed file saved as UTF-16 with a BOM, as the editor does', async () => {
        const little = path.join(mobs, 'utf16le.yml');
        fs.writeFileSync(little, Buffer.from('\uFEFFLittleMob:\n  Type: ZOMBIE\n', 'utf16le'));
        const big = path.join(mobs, 'utf16be.yml');
        fs.writeFileSync(big, Buffer.from('\uFEFFBigMob:\n  Type: ZOMBIE\n', 'utf16le').swap16());
        sinon
            .stub(vscode.workspace, 'findFiles')
            .resolves([vscode.Uri.file(little), vscode.Uri.file(big)]);

        await scanAllDocuments();

        assert.deepStrictEqual(mobNames(), ['BigMob', 'LittleMob']);
    });

    test('reads from the editor an open document whose file cannot be read from the disk', async () => {
        const open = savedFile('unreadable.yml', 'SavedMob:\n  Type: ZOMBIE\n');
        await editWithoutSaving(open, 'UnsavedMob:\n  Type: ZOMBIE\n');
        const fileSystem = vscode.workspace.fs;
        sinon.stub(vscode.workspace, 'fs').get(() => ({
            ...fileSystem,
            readFile: async (uri: vscode.Uri) => {
                if (uri.toString() === open.toString()) {
                    throw vscode.FileSystemError.NoPermissions(uri);
                }
                return fileSystem.readFile(uri);
            },
        }));
        sinon.stub(vscode.workspace, 'findFiles').resolves([open]);

        await scanAllDocuments();

        assert.deepStrictEqual(mobNames(), ['UnsavedMob']);
    });

    test('reads a closed file whose rows end with a lone carriage return, as the editor does', async () => {
        const closed = savedFile(
            'oldmac.yml',
            'FirstMob:\r  Type: ZOMBIE\rSecondMob:\r  Type: SKELETON\r'
        );
        sinon.stub(vscode.workspace, 'findFiles').resolves([closed]);

        await scanAllDocuments();

        const nodes = nodeStore
            .nodesOf('mob')
            .map(({ name }) => [name.text, name.range.start.line]);
        assert.deepStrictEqual(nodes, [
            ['FirstMob', 0],
            ['SecondMob', 2],
        ]);
    });
});
