import * as assert from 'assert';
import path from 'path';

import * as vscode from 'vscode';

import { getDocumentLastPosition, waitForMythicScript } from '..';
import { shippedDatasets } from '../../core/shippedDatasets';

suite('Metaskill File Completions', () => {
    /** The editor that each test shows: the active editor can be another one by then. */
    let editor: vscode.TextEditor;

    setup(async () => {
        const uri = vscode.Uri.file(
            path.resolve(__dirname, '../../../test/fixtures/mythicmobs/skills/testskill.yml')
        );
        const document = await vscode.workspace.openTextDocument(uri);
        editor = await vscode.window.showTextDocument(document);
        await waitForMythicScript(document);
    });

    suite('Completions Checker', () => {
        let completions: vscode.CompletionList | undefined;

        test('Should provide completions for MythicScript', async () => {
            const position = new vscode.Position(0, 0);
            completions = await vscode.commands.executeCommand<vscode.CompletionList>(
                'vscode.executeCompletionItemProvider',
                editor.document.uri,
                position
            );
            assert.ok(completions);
            assert.ok(completions.items.length > 0);
        });

        test('Should provide correct completions for metaskill files', async () => {
            const inserted = await editor.edit((editBuilder) => {
                editBuilder.insert(getDocumentLastPosition(editor.document), '\ntestskill:\n');
            });
            assert.ok(inserted, 'the editor took no edit');

            completions = await vscode.commands.executeCommand<vscode.CompletionList>(
                'vscode.executeCompletionItemProvider',
                editor.document.uri,
                getDocumentLastPosition(editor.document)
            );

            assert.ok(completions);
            const expectedCompletions = Object.keys(
                shippedDatasets().object('schemas/metaskill.json')
            );
            const actualCompletions = completions.items.map((item) => item.label);
            assert.deepStrictEqual(actualCompletions.sort(), expectedCompletions.sort());
        });
    });
});
