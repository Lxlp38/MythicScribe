import * as vscode from 'vscode';

import * as assert from '../assert';
import type { MythicScribeApi } from '../../../src/MythicScribe';

// The extension itself runs here, in the browser, on the Bundled copy: Test mode never downloads.
suite('The web build on the Bundled copy', () => {
    let document: vscode.TextDocument;

    suiteSetup(async function () {
        this.timeout(60000);
        const api = await vscode.extensions
            .getExtension<MythicScribeApi>('Lxlp.mythicscribe')!
            .activate();
        // The workspace is test/fixtures (test/web/runTests.ts).
        const folder = vscode.workspace.workspaceFolders![0].uri;
        document = await vscode.workspace.openTextDocument(
            vscode.Uri.joinPath(folder, 'mythicmobs/skills/testskill.yml')
        );
        // The data loads in the background.
        await api.whenDatasetsLoaded();
    });

    async function completionsOf(line: string): Promise<string[]> {
        const editor = await vscode.window.showTextDocument(document);
        await editor.edit((edit) => {
            edit.replace(
                new vscode.Range(0, 0, document.lineCount, 0),
                `testskill:\n  Skills:\n${line}`
            );
        });
        const completions = await vscode.commands.executeCommand<vscode.CompletionList>(
            'vscode.executeCompletionItemProvider',
            document.uri,
            new vscode.Position(2, line.length)
        );
        return completions.items.map(({ label }) =>
            typeof label === 'string' ? label : label.label
        );
    }

    test('a Mechanic completes in a MythicMobs file', async () => {
        const labels = await completionsOf('  - ');
        assert.ok(labels.includes('damage'), labels.join());
    });

    test('an Enum value completes in a MythicMobs file', async () => {
        const labels = await completionsOf('  - sound{audience=');
        assert.ok(labels.includes('world'), labels.join());
    });
});
