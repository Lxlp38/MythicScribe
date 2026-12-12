import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';

import { loadNodeEvents } from '../../../src/common/mythicnodes/utils/NodeEvents';
import { scribeCodeLensProvider } from '../../../src/common/providers/codeLensProvider';
import { ConfigProvider } from '../../../src/common/providers/configProvider';
import { waitFor, waitForMythicScript } from '..';
import { removeTestFolder } from '../removeTestFolder';

// The extension itself runs here, with no setting of the user: no test saves a file. The rules are
// tested in test/core/suite/workspacesync.test.ts and heldfindings.test.ts.
suite('Files update as you type', () => {
    const global = vscode.ConfigurationTarget.Global;
    const settings = () => vscode.workspace.getConfiguration('MythicScribe');
    let folder: string;

    suiteSetup(async () => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        await vscode.extensions.getExtension('Lxlp.mythicscribe')!.activate();
    });

    suiteTeardown(() => removeTestFolder(folder));

    teardown(async () => {
        // In a test run VS Code asks nothing: it closes without saving.
        await vscode.window.tabGroups.close(
            vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs)
        );
    });

    /** Opens a new file of the MythicMobs folder, with the text saved. */
    async function open(file: string, text: string): Promise<vscode.TextDocument> {
        const onDisk = path.join(folder, 'MythicMobs', file);
        fs.mkdirSync(path.dirname(onDisk), { recursive: true });
        fs.writeFileSync(onDisk, text);
        const document = await vscode.workspace.openTextDocument(onDisk);
        await vscode.window.showTextDocument(document, { preview: false });
        await waitForMythicScript(document);
        return document;
    }

    /** Writes the text at the start of the document, without saving it. */
    async function type(document: vscode.TextDocument, text: string): Promise<void> {
        const edit = new vscode.WorkspaceEdit();
        edit.insert(document.uri, new vscode.Position(0, 0), text);
        await vscode.workspace.applyEdit(edit);
        assert.ok(document.isDirty);
    }

    /** The rows of the document that have a CodeLens. */
    async function lensRows(document: vscode.TextDocument): Promise<number[]> {
        const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>(
            'vscode.executeCodeLensProvider',
            document.uri
        );
        return lenses.map(({ range }) => range.start.line);
    }

    /** How many places Go to Definition finds for the first `word` of the document. */
    async function definitions(document: vscode.TextDocument, word: string): Promise<number> {
        const at = document.positionAt(document.getText().indexOf(word) + 1);
        const found = await vscode.commands.executeCommand<unknown[]>(
            'vscode.executeDefinitionProvider',
            document.uri,
            at
        );
        return found.length;
    }

    test('the Marks of a document follow its edits', async () => {
        const document = await open('Skills/marks.yml', '');
        await type(document, 'Ask:\n  Skills:\n  - message{m=<skill.who>}\n');
        const atFirst = await waitFor(
            'the CodeLens of the metaskill typed',
            () => lensRows(document),
            (rows) => rows.length > 0
        );
        assert.deepStrictEqual(atFirst, [0]);

        await type(document, '# a row\n# and another\n');
        const moved = await waitFor(
            'the CodeLens to follow its metaskill',
            () => lensRows(document),
            (rows) => rows.length > 0 && rows[0] !== 0
        );
        assert.deepStrictEqual(moved, [2]);
    });

    test('a Node typed and closed without saving is forgotten', async () => {
        const rider = await open('Mobs/rider.yml', 'Rider:\n  Mount: TypedMob\n');
        const typed = await open('Mobs/typed.yml', 'SavedMob:\n  Type: ZOMBIE\n');
        await type(typed, 'TypedMob:\n  Type: ZOMBIE\n');
        await waitFor(
            'the Node typed to be known',
            () => definitions(rider, 'TypedMob'),
            (found) => found === 1
        );

        const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
        const tab = tabs.find(
            ({ input }) =>
                input instanceof vscode.TabInputText &&
                input.uri.toString() === typed.uri.toString()
        );
        // VS Code puts the saved text back before it closes the document: an edit like any other.
        await vscode.window.tabGroups.close(tab!);

        await waitFor(
            'the Node typed to be forgotten',
            () => definitions(rider, 'TypedMob'),
            (found) => found === 0
        );
    });

    test('a document of a read-only file system, at the path of a file of Nodes, is not read', async () => {
        const rider = await open('Mobs/old-rider.yml', 'OldRider:\n  Mount: OldTextMob\n');
        // As the `git:` document of a diff: the path is the file's, and the text is another one.
        let text = 'FirstMob:\n  Type: ZOMBIE\n';
        let version = 0;
        const written = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
        const refuse = () => {
            throw vscode.FileSystemError.NoPermissions();
        };
        const provider = vscode.workspace.registerFileSystemProvider(
            'mythicscribe-readonly',
            {
                onDidChangeFile: written.event,
                watch: () => new vscode.Disposable(() => undefined),
                stat: () => ({
                    type: vscode.FileType.File,
                    ctime: 0,
                    mtime: version,
                    size: text.length,
                }),
                readFile: () => new TextEncoder().encode(text),
                readDirectory: () => [],
                createDirectory: refuse,
                writeFile: refuse,
                delete: refuse,
                rename: refuse,
            },
            { isReadonly: true }
        );
        try {
            const uri = vscode.Uri.from({
                scheme: 'mythicscribe-readonly',
                path: '/MythicMobs/Mobs/old.yml',
            });
            const document = await vscode.workspace.openTextDocument(uri);
            await vscode.window.showTextDocument(document, { preview: false });

            text = 'OldTextMob:\n  Type: ZOMBIE\n';
            version++;
            written.fire([{ type: vscode.FileChangeType.Changed, uri }]);
            await waitFor(
                'the document to have the new text',
                () => document.getText(),
                (found) => found === text
            );

            assert.strictEqual(await definitions(rider, 'OldTextMob'), 0);
        } finally {
            provider.dispose();
            written.dispose();
        }
    });

    // This one wires the events of the test's own copy of the extension.
    test('a decoration option turned off draws the Marks again at once', async () => {
        const subscriptions: vscode.Disposable[] = [];
        const context = { subscriptions } as unknown as vscode.ExtensionContext;
        let drawn = 0;
        const counting = scribeCodeLensProvider.onDidChangeCodeLenses(() => drawn++);
        try {
            ConfigProvider.addContextSubscriptions(context);
            loadNodeEvents(context);

            await settings().update('decorationOptions', { delayTracking: false }, global);

            await waitFor(
                'the Marks to be drawn again',
                () => drawn,
                (times) => times > 0
            );
        } finally {
            await settings().update('decorationOptions', undefined, global);
            subscriptions.forEach((subscription) => subscription.dispose());
        }

        // Once the extension has ended, the option draws nothing.
        drawn = 0;
        ConfigProvider.registry.decorationOptions.reset();
        counting.dispose();
        assert.strictEqual(drawn, 0);
    });
});
