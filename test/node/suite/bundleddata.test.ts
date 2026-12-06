import * as assert from 'assert';
import * as path from 'path';

import * as vscode from 'vscode';

import { waitForMythicScript } from '..';

// The extension itself runs here, on the data it ships with.
suite('Attributes of the real data', () => {
    let document: vscode.TextDocument;

    suiteSetup(async function () {
        this.timeout(60000);
        await vscode.extensions.getExtension('Lxlp.mythicscribe')!.activate();
        const uri = vscode.Uri.file(
            path.resolve(__dirname, '../../../test/fixtures/mythicmobs/skills/testskill.yml')
        );
        document = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(document);
        await waitForMythicScript(document);
        // The data loads in the background.
        for (let i = 0; i < 100; i++) {
            if ((await completionsOf('  - actionmessage{')).length > 0) {
                return;
            }
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
        assert.fail('The data did not load');
    });

    async function writeLine(line: string): Promise<vscode.Position> {
        const editor = await vscode.window.showTextDocument(document);
        await editor.edit((edit) => {
            edit.replace(
                new vscode.Range(0, 0, document.lineCount, 0),
                `testskill:\n  Skills:\n${line}`
            );
        });
        return new vscode.Position(2, line.length);
    }

    async function completionsOf(line: string): Promise<string[]> {
        const position = await writeLine(line);
        const completions = await vscode.commands.executeCommand<vscode.CompletionList>(
            'vscode.executeCompletionItemProvider',
            document.uri,
            position
        );
        return completions.items
            .map(({ label }) => (typeof label === 'string' ? label : label.label))
            .filter((label) => label !== 'testskill' && label !== 'Skills');
    }

    async function hoverOf(line: string, word: string): Promise<string> {
        const position = await writeLine(line);
        const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
            'vscode.executeHoverProvider',
            document.uri,
            position.with({ character: line.indexOf(word) + 1 })
        );
        return hovers
            .flatMap((hover) => hover.contents as vscode.MarkdownString[])
            .map((content) => content.value)
            .join('\n');
    }

    test('an Attribute completes with the values of its Enum', async () => {
        const labels = await completionsOf('  - sound{audience=');
        assert.ok(labels.includes('world'), labels.join());
    });

    test('an Attribute completes with the values it lists', async () => {
        const labels = await completionsOf('  - setlevel{action=');
        assert.ok(labels.includes('SUBTRACT'), labels.join());
    });

    test('a boolean completes with true and false', async () => {
        const labels = await completionsOf('  - damage{ignorearmor=');
        assert.ok(labels.includes('true') && labels.includes('false'), labels.join());
    });

    test('the hover of an Attribute shows the Java class', async () => {
        assert.match(
            await hoverOf('  - damage{ignorearmor=true}', 'ignorearmor'),
            /Type `(Placeholder)?Boolean`/
        );
    });

    test('the hover of a Mechanic shows the Java class of each Attribute', async () => {
        assert.match(await hoverOf('  - damage{a=1}', 'damage'), /`(Placeholder)?Boolean` \|/);
    });

    /** The completions of a line once they include `label`: the placeholders load last. */
    async function completionsWith(line: string, label: string): Promise<string[]> {
        let labels: string[] = [];
        for (let i = 0; i < 50 && !labels.includes(label); i++) {
            labels = await completionsOf(line);
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        return labels;
    }

    test('a placeholder completes from the Placeholder Datasets', async () => {
        const labels = await completionsWith('  - message{m=<caster.', 'absorption');
        assert.ok(labels.includes('absorption'), labels.join());
    });

    test('a Meta keyword completes after a placeholder', async () => {
        const labels = await completionsWith('  - message{m=<caster.absorption.', 'formatted');
        assert.ok(labels.includes('formatted'), labels.join());
    });
});
