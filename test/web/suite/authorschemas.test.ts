import * as assert from 'assert';

import * as vscode from 'vscode';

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
        const deadline = Date.now() + 30000;
        let warnings: string[] = [];
        while (warnings.length === 0 && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            warnings = vscode.languages.getDiagnostics(uri).map(({ message }) => message);
        }
        assert.deepStrictEqual(warnings, ['Missing property "link".']);
    });
});
