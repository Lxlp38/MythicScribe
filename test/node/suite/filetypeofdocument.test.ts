import * as assert from 'assert';
import * as path from 'path';

import * as vscode from 'vscode';

import { waitFor, waitForMythicScript } from '..';

// The extension itself runs here: each provider asks the file type of the document it is given.
suite('The file type of a document', () => {
    const MOB = 'mobs/testmob.yml';
    const ITEM = 'items/testitem.yml';
    const SPAWN = 'randomspawns/testspawn.yml';
    const root = path.resolve(__dirname, '../../../test/fixtures/mythicmobs');
    const NEW_LINE = new vscode.Position(1, 2);
    const global = vscode.ConfigurationTarget.Global;

    async function open(
        file: string,
        text: string,
        column = vscode.ViewColumn.One
    ): Promise<vscode.TextDocument> {
        const document = await vscode.workspace.openTextDocument(
            vscode.Uri.file(path.join(root, file))
        );
        const editor = await vscode.window.showTextDocument(document, column);
        await waitForMythicScript(document);
        await editor.edit((edit) =>
            edit.replace(new vscode.Range(0, 0, document.lineCount, 0), text)
        );
        return document;
    }

    async function completions(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<string[]> {
        const list = await vscode.commands.executeCommand<vscode.CompletionList>(
            'vscode.executeCompletionItemProvider',
            document.uri,
            position
        );
        return list.items.map(({ label }) => (typeof label === 'string' ? label : label.label));
    }

    async function hover(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<string> {
        const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
            'vscode.executeHoverProvider',
            document.uri,
            position
        );
        return hovers
            .flatMap(({ contents }) => contents as vscode.MarkdownString[])
            .map(({ value }) => value)
            .join('\n');
    }

    async function links(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<(vscode.Location | vscode.LocationLink)[]> {
        return vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
            'vscode.executeDefinitionProvider',
            document.uri,
            position
        );
    }

    suiteSetup(async function () {
        this.timeout(60000);
        await vscode.extensions.getExtension('Lxlp.mythicscribe')!.activate();
        // Words of the open files are no completions of the extension.
        await vscode.workspace
            .getConfiguration('editor')
            .update('wordBasedSuggestions', 'off', global);
        // The data loads in the background.
        const mob = await open(MOB, 'a:\n  ');
        await waitFor(
            'the data to load: `BossBar` among the completions of a mob',
            () => completions(mob, NEW_LINE),
            (labels) => labels.includes('BossBar'),
            30000
        );
    });

    suiteTeardown(() =>
        vscode.workspace
            .getConfiguration('editor')
            .update('wordBasedSuggestions', undefined, global)
    );

    test('two documents side by side each get the Schema of their own file type', async () => {
        const mob = await open(MOB, 'a:\n  Health: 1\n  ');
        const item = await open(ITEM, 'a:\n  Id: STONE\n  ', vscode.ViewColumn.Two);
        try {
            // The item is in focus; the mob is asked first.
            const below = new vscode.Position(2, 2);
            const ofMob = await completions(mob, below);
            assert.ok(ofMob.includes('BossBar'), ofMob.slice(0, 40).join());
            assert.ok(!ofMob.includes('Lore'), ofMob.slice(0, 40).join());
            const ofItem = await completions(item, below);
            assert.ok(ofItem.includes('Lore'), ofItem.slice(0, 40).join());
            assert.ok(!ofItem.includes('BossBar'), ofItem.slice(0, 40).join());

            assert.match(await hover(mob, new vscode.Position(1, 4)), /Health/);
            assert.match(await hover(item, new vscode.Position(1, 3)), /\bId\b/);
        } finally {
            // While the test window is not in the foreground, VS Code can keep the editor of
            // the second column as the active editor, whatever the tests show after it in the
            // first: the extension would then switch, and document, the wrong document.
            await vscode.window.tabGroups.close(
                vscode.window.tabGroups.all.filter(
                    ({ viewColumn }) => viewColumn !== vscode.ViewColumn.One
                )
            );
        }
    });

    test('a YAML file outside MythicMobs gets no suggestions or hovers', async () => {
        const text = 'a:\n  Health: 1\n  Skills:\n  - message{m=hi}\n  - ';
        const outside = await vscode.workspace.openTextDocument({
            language: 'yaml',
            content: text,
        });
        const ask = async () => [
            ...(await completions(outside, new vscode.Position(4, 4))),
            ...(await completions(outside, NEW_LINE)),
            await hover(outside, new vscode.Position(1, 4)),
            await hover(outside, new vscode.Position(3, 6)),
        ];

        // While a file of MythicMobs is in focus,
        await open(MOB, 'a:\n  ');
        assert.deepStrictEqual(await ask(), ['', '']);
        // and while it is.
        await vscode.window.showTextDocument(outside);
        assert.deepStrictEqual(await ask(), ['', '']);
    });

    test('a file outside MythicMobs gets no Links, even in MythicScript', async () => {
        const config = vscode.workspace.getConfiguration('MythicScribe');
        await config.update('fileParsingPolicy', { parseOnModification: true }, global);
        try {
            await open('skills/testskill.yml', 'LinkTarget:\n  Skills:\n  - message{m=hi}\n');
            const text = 'a:\n  Skills:\n  - skill:LinkTarget\n';
            const at = new vscode.Position(2, 12);
            const inside = await open(MOB, text);
            const found = await waitFor(
                'the Link to `LinkTarget` in a file of MythicMobs',
                async () => (await links(inside, at)).map(String),
                (targets) => targets.length > 0
            );
            assert.strictEqual(found.length, 1, 'the Link in a file of MythicMobs');

            const outside = await vscode.workspace.openTextDocument({
                language: 'mythicscript',
                content: text,
            });
            assert.deepStrictEqual(await links(outside, at), []);
        } finally {
            await config.update('fileParsingPolicy', undefined, global);
        }
    });

    test('changing the patterns in the settings takes effect without a restart', async () => {
        const spawn = await open(SPAWN, 'a:\n  ');
        const isSpawn = (labels: string[]) =>
            labels.includes('Reason') && !labels.includes('BossBar');
        const isMob = (labels: string[]) =>
            labels.includes('BossBar') && !labels.includes('Reason');
        assert.ok(isSpawn(await completions(spawn, NEW_LINE)));

        const config = vscode.workspace.getConfiguration('MythicScribe');
        await config.update(
            'fileRegex',
            { Mob: '[\\\\/]randomspawns[\\\\/]', RandomSpawn: '' },
            global
        );
        try {
            await waitFor('the completions of a mob', () => completions(spawn, NEW_LINE), isMob);
        } finally {
            await config.update('fileRegex', undefined, global);
        }
        await waitFor(
            'the completions of a random spawn again',
            () => completions(spawn, NEW_LINE),
            isSpawn
        );
    });
});
