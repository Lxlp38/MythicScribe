import * as assert from 'assert';
import * as path from 'path';

import * as vscode from 'vscode';

import { waitFor } from '..';

// VS Code's JSON support checks the files whose names end as `jsonValidation` in package.json
// says, with the schemas for authors that the extension ships.
suite('The schemas for authors in the editor', () => {
    const samples = path.resolve(__dirname, '../../../test/fixtures/datasets');

    /** The warnings of a sample once VS Code has checked it: it checks in the background. */
    async function warningsOf(sample: string): Promise<string[]> {
        const uri = vscode.Uri.file(path.join(samples, sample));
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
        const diagnostics = await waitFor(
            `the warnings of ${sample}`,
            () => vscode.languages.getDiagnostics(uri),
            (found) => found.length > 0,
            30000
        );
        return diagnostics.map(({ message }) => message);
    }

    test('a Custom dataset with a Mechanic without `link` warns of it', async function () {
        this.timeout(60000);
        const warnings = await warningsOf('bad/mechanic-without-link.mythicdatasets.json');
        assert.deepStrictEqual(warnings, ['Missing property "link".']);
    });

    test('a Custom dataset with meta/plugins.json warns of it', async function () {
        this.timeout(60000);
        const warnings = await warningsOf('bad/meta-plugins.mythicdatasets.json');
        assert.deepStrictEqual(warnings, ['Property meta/plugins.json is not allowed.']);
    });

    test('a Bundle with `path` in place of `pathOrUrl` warns of both', async function () {
        this.timeout(60000);
        const warnings = await warningsOf('bad/path-not-pathorurl.mythicbundle.json');
        assert.deepStrictEqual(warnings.sort(), [
            'Missing property "pathOrUrl".',
            'Property path is not allowed.',
        ]);
    });
});
