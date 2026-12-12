import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import { loadDatasetsAndScan } from '../../../src/common/datasets/datasets';
import { loadNodeEvents, scanAllDocuments } from '../../../src/common/mythicnodes/utils/NodeEvents';
import { scribeCodeLensProvider } from '../../../src/common/providers/codeLensProvider';
import { ConfigProvider, extensionSettings } from '../../../src/common/providers/configProvider';
import { nodeStore } from '../../../src/common/providers/nodeStoreProvider';
import { setSettings } from '../../../src/core/settings';
import { useShippedFileTypes } from '../../core/shippedDatasets';
import { waitFor } from '..';
import { removeTestFolder } from '../removeTestFolder';

// The rules of the changes on disk are tested in test/core/suite/workspacesync.test.ts. This
// checks that the extension watches the disk and hands what it hears to its store. The test run has
// no workspace folder: the searches and the watcher are pointed at a temporary one, as VS Code
// points them at a workspace folder.
suite('Files changed on disk by another program', () => {
    let folder: string;
    let mobs: string;
    let context: vscode.ExtensionContext;
    let watch: sinon.SinonSpy;

    suiteSetup(() => {
        useShippedFileTypes();
        setSettings(extensionSettings);
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        mobs = path.join(folder, 'MythicMobs', 'Mobs');
        context = {
            subscriptions: [],
            extensionUri: vscode.extensions.getExtension('Lxlp.mythicscribe')!.extensionUri,
            globalStorageUri: vscode.Uri.file(path.join(folder, 'storage')),
        } as unknown as vscode.ExtensionContext;
        ConfigProvider.addContextSubscriptions(context);
        loadNodeEvents(context);
    });

    suiteTeardown(() => {
        context.subscriptions.forEach((subscription) => subscription.dispose());
        removeTestFolder(folder);
    });

    setup(() => {
        fs.rmSync(mobs, { recursive: true, force: true, maxRetries: 10 });
        fs.mkdirSync(mobs, { recursive: true });
        const { createFileSystemWatcher, findFiles } = vscode.workspace;
        const inFolder = (pattern: vscode.GlobPattern) =>
            typeof pattern === 'string'
                ? new vscode.RelativePattern(vscode.Uri.file(folder), pattern)
                : pattern;
        watch = sinon
            .stub(vscode.workspace, 'createFileSystemWatcher')
            .callsFake((pattern) => createFileSystemWatcher(inFolder(pattern)));
        sinon
            .stub(vscode.workspace, 'findFiles')
            .callsFake((include, exclude) => findFiles(inFolder(include), exclude));
    });

    teardown(() => sinon.restore());

    /** A file that defines one Mob. */
    function mob(name: string): string {
        return `${name}:\n  Type: ZOMBIE\n`;
    }

    /** Asserts that the store comes to hold the Mobs of these names, and no other. */
    async function assertMobs(...names: string[]): Promise<void> {
        const held = await waitFor(
            `the store to hold the Mobs ${names.join(', ') || '(none)'}`,
            () =>
                nodeStore
                    .nodesOf('mob')
                    .map(({ name }) => name.text)
                    .sort(),
            (found) => found.join() === names.join()
        );
        assert.deepStrictEqual(held, names);
    }

    test('with parseOnStartup off, nothing is watched', async () => {
        const global = vscode.ConfigurationTarget.Global;
        const settings = () => vscode.workspace.getConfiguration('MythicScribe');
        await settings().update('fileParsingPolicy', { parseOnStartup: false }, global);
        try {
            await loadDatasetsAndScan(context);
        } finally {
            await settings().update('fileParsingPolicy', undefined, global);
        }

        assert.ok(watch.notCalled);
    });

    test('files written, changed and deleted outside VS Code reach the store', async () => {
        fs.writeFileSync(path.join(mobs, 'scanned.yml'), mob('ScannedMob'));
        await scanAllDocuments();
        await assertMobs('ScannedMob');
        let drawn = 0;
        const counting = scribeCodeLensProvider.onDidChangeCodeLenses(() => drawn++);
        context.subscriptions.push(counting);

        fs.writeFileSync(path.join(mobs, 'written.yml'), mob('WrittenMob'));
        await assertMobs('ScannedMob', 'WrittenMob');
        assert.strictEqual(drawn, 1);

        fs.writeFileSync(path.join(mobs, 'written.yml'), mob('ChangedMob'));
        await assertMobs('ChangedMob', 'ScannedMob');

        fs.rmSync(path.join(mobs, 'scanned.yml'));
        await assertMobs('ChangedMob');

        // A folder moved in or out can be told as one path, with none of its files.
        const outside = path.join(folder, 'outside');
        fs.mkdirSync(outside);
        fs.writeFileSync(path.join(outside, 'boss.yml'), mob('BossMob'));
        fs.renameSync(outside, path.join(mobs, 'Bosses'));
        await assertMobs('BossMob', 'ChangedMob');

        fs.rmSync(path.join(mobs, 'Bosses'), { recursive: true, maxRetries: 10 });
        await assertMobs('ChangedMob');
    });

    test('a server folder moved into a workspace with no file of Nodes is read', async () => {
        await scanAllDocuments();
        await assertMobs();
        // Filled out of sight of the watcher, which then tells of the folder alone.
        const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        const server = path.join(folder, 'Server');
        const moved = path.join(outside, 'plugins', 'MythicMobs', 'Mobs');
        fs.mkdirSync(moved, { recursive: true });
        fs.writeFileSync(path.join(moved, 'a.yml'), mob('MovedMob'));
        try {
            fs.renameSync(outside, server);
            await assertMobs('MovedMob');
        } finally {
            fs.rmSync(server, { recursive: true, force: true, maxRetries: 10 });
        }
    });

    test('a file that VS Code cannot look at is not taken for a deleted one', async () => {
        const locked = path.join(mobs, 'locked.yml');
        await scanAllDocuments();
        // Heard of before it is deleted: VS Code drops a file created and deleted at once.
        fs.writeFileSync(locked, mob('LockedMob'));
        await assertMobs('LockedMob');
        const real = vscode.workspace.fs;
        sinon.stub(vscode.workspace, 'fs').get(() => ({
            ...real,
            stat: (uri: vscode.Uri) =>
                path.basename(uri.path) === 'locked.yml'
                    ? Promise.reject(vscode.FileSystemError.NoPermissions(uri))
                    : real.stat(uri),
        }));

        fs.rmSync(locked);
        fs.writeFileSync(path.join(mobs, 'other.yml'), mob('OtherMob'));
        await assertMobs('LockedMob', 'OtherMob');

        // Looked at again with the next batch.
        sinon.restore();
        fs.writeFileSync(path.join(mobs, 'other.yml'), mob('NextMob'));
        await assertMobs('NextMob');
    });

    test('a document deleted on disk while it is open is forgotten once it closes', async () => {
        const file = path.join(mobs, 'open.yml');
        const other = path.join(mobs, 'other.yml');
        await scanAllDocuments();
        // Heard of before they are deleted: VS Code drops a file created and deleted at once.
        fs.writeFileSync(file, mob('OpenMob'));
        fs.writeFileSync(other, mob('OtherMob'));
        await assertMobs('OpenMob', 'OtherMob');
        // As a user opens it: VS Code keeps a document that `openTextDocument` opened for minutes
        // after its editor closes.
        await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file));
        await waitFor(
            'the document to be open',
            () => vscode.workspace.textDocuments.map(({ uri }) => path.basename(uri.path)),
            (names) => names.includes('open.yml')
        );

        fs.rmSync(file);
        // Deleted after it, so that the store has heard of both once this one is forgotten.
        fs.rmSync(other);
        await assertMobs('OpenMob');

        await vscode.window.tabGroups.close(
            vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs)
        );
        await assertMobs();
    });

    test('a file that excludeGlobPattern leaves out is read once saved, and forgotten once it closes', async () => {
        const global = vscode.ConfigurationTarget.Global;
        const settings = () => vscode.workspace.getConfiguration('MythicScribe');
        const inFolder = { uri: vscode.Uri.file(folder), name: 'mobs', index: 0 };
        sinon
            .stub(vscode.workspace, 'getWorkspaceFolder')
            .callsFake((uri) =>
                uri.toString().startsWith(`${inFolder.uri.toString()}/`) ? inFolder : undefined
            );
        const copy = vscode.Uri.file(path.join(mobs, 'old', 'copy.yml'));
        fs.mkdirSync(path.join(mobs, 'old'));
        fs.writeFileSync(copy.fsPath, mob('CopyMob'));
        fs.writeFileSync(path.join(mobs, 'a.yml'), mob('AMob'));
        await settings().update('fileParsingPolicy', { excludeGlobPattern: '**/old/**' }, global);
        try {
            await scanAllDocuments();
            await assertMobs('AMob');
            await vscode.commands.executeCommand('vscode.open', copy);
            const document = await waitFor(
                'the document to be open',
                () =>
                    vscode.workspace.textDocuments.find(
                        ({ uri }) => uri.toString() === copy.toString()
                    ),
                (found) => found !== undefined
            );
            const edit = new vscode.WorkspaceEdit();
            edit.insert(copy, new vscode.Position(0, 0), 'My');
            await vscode.workspace.applyEdit(edit);
            await document!.save();
            await assertMobs('AMob', 'MyCopyMob');

            await vscode.window.tabGroups.close(
                vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs)
            );
            await assertMobs('AMob');
        } finally {
            await settings().update('fileParsingPolicy', undefined, global);
        }
    });
});
