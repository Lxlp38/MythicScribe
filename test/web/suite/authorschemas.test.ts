import * as assert from 'assert';

import * as vscode from 'vscode';

import { waitFor } from '../waitFor';

// VS Code for the Web checks the files whose names end as `jsonValidation` in package.json says,
// with the schemas for authors that the extension ships: here they come from its URL, not a file.
suite('The schemas for authors in the browser', () => {
    test('a Custom dataset with a Mechanic without `link` warns of it', async function () {
        this.timeout(60000);
        // The workspace is test/fixtures (test/web/runTests.ts).
        const folder = vscode.workspace.workspaceFolders![0].uri;
        const uri = vscode.Uri.joinPath(
            folder,
            'datasets/bad/mechanic-without-link.mythicdatasets.json'
        );
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
        // VS Code checks the file in the background.
        const warnings = await waitFor(
            'the warnings of the schema for authors',
            () => vscode.languages.getDiagnostics(uri).map(({ message }) => message),
            (messages) => messages.length > 0,
            30000
        );
        assert.deepStrictEqual(warnings, ['Missing property "link".']);
    });
});
