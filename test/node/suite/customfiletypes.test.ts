import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';

import { waitFor, waitForMythicScript } from '..';
import { removeTestFolder } from '../removeTestFolder';

/** A Custom dataset of widgets: their File type, its Schema, and the Enum of their names. */
const widgets = {
    shape: 3,
    datasets: {
        'meta/filetypes.json': {
            zzzwidget: {
                title: 'ZzzWidget',
                plugin: 'MythicMobs',
                folder: 'ZzzWidgets',
                schema: 'zzzwidget',
                nodes: true,
            },
        },
        'schemas/zzzwidget.json': {
            Parent: { type: 'enum', enum: 'zzzwidget', description: 'The zzz parent widget' },
        },
        'composed/zzzwidget.json': {
            description: '',
            parts: [{ source: 'nodes', fileType: 'zzzwidget' }],
        },
    },
};

// The extension itself runs here, with a Custom dataset in the settings that adds a File type:
// its providers answer in a file of that type as in one of a built-in type.
suite('A Custom File type in the editor', () => {
    const global = vscode.ConfigurationTarget.Global;
    const settings = () => vscode.workspace.getConfiguration('MythicScribe');
    let folder: string;
    let file: vscode.Uri;

    suiteSetup(async function () {
        this.timeout(60000);
        await vscode.extensions.getExtension('Lxlp.mythicscribe')!.activate();
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        const dataset = path.join(folder, 'widgets.json');
        fs.writeFileSync(dataset, JSON.stringify(widgets));
        const widgetFolder = path.join(folder, 'MythicMobs', 'ZzzWidgets');
        fs.mkdirSync(widgetFolder, { recursive: true });
        file = vscode.Uri.file(path.join(widgetFolder, 'w.yml'));
        fs.writeFileSync(file.fsPath, '');
        await settings().update(
            'customDatasets',
            [{ source: 'File', pathOrUrl: vscode.Uri.file(dataset).toString() }],
            global
        );
        await settings().update('checks', { 'missing-node': 'warning' }, global);
        await settings().update('fileParsingPolicy', { parseOnModification: true }, global);
        await vscode.commands.executeCommand('MythicScribe.loadDatasets');
    });

    suiteTeardown(async function () {
        this.timeout(60000);
        await vscode.window.showTextDocument(file);
        await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
        await settings().update('customDatasets', undefined, global);
        await settings().update('checks', undefined, global);
        await settings().update('fileParsingPolicy', undefined, global);
        await vscode.commands.executeCommand('MythicScribe.loadDatasets');
        removeTestFolder(folder);
    });

    test('a file of it gets completions, hovers, Go to Definition and warnings', async () => {
        const document = await vscode.workspace.openTextDocument(file);
        const editor = await vscode.window.showTextDocument(document);
        await waitForMythicScript(document);
        const text = 'Gear:\n  Parent: Cog\nCog:\n  Parent: Missing\n  \n';
        await editor.edit((edit) =>
            edit.replace(new vscode.Range(0, 0, document.lineCount, 0), text)
        );

        const completions = await waitFor(
            'the options of a widget among the completions',
            async () =>
                (
                    await vscode.commands.executeCommand<vscode.CompletionList>(
                        'vscode.executeCompletionItemProvider',
                        document.uri,
                        new vscode.Position(4, 2)
                    )
                ).items.map(({ label }) => (typeof label === 'string' ? label : label.label)),
            (labels) => labels.includes('Parent')
        );
        assert.ok(completions.includes('Parent'));

        const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
            'vscode.executeHoverProvider',
            document.uri,
            new vscode.Position(1, 4)
        );
        assert.match(
            hovers
                .flatMap(({ contents }) => contents as vscode.MarkdownString[])
                .map(({ value }) => value)
                .join('\n'),
            /The zzz parent widget/
        );

        const targets = await waitFor(
            'Go to Definition from the Link to Cog',
            async () =>
                (
                    await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
                        'vscode.executeDefinitionProvider',
                        document.uri,
                        new vscode.Position(1, 11)
                    )
                ).map((target) =>
                    'targetUri' in target
                        ? `${path.basename(target.targetUri.fsPath)}:${target.targetRange.start.line}`
                        : `${path.basename(target.uri.fsPath)}:${target.range.start.line}`
                ),
            (found) => found.length > 0
        );
        assert.deepStrictEqual(targets, ['w.yml:2']);

        await waitFor(
            'the warning of the widget that no file defines',
            () => vscode.languages.getDiagnostics(document.uri).map(({ message }) => message),
            (messages) => messages.includes('Unresolved zzzwidget at Cog -> Missing')
        );
    });
});
