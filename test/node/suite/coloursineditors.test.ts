import * as assert from 'assert';
import { isDeepStrictEqual } from 'util';

import * as sinon from 'sinon';
import * as vscode from 'vscode';

import {
    registerScribeColorProvider,
    scribeColorProvider,
} from '../../../src/common/color/colorprovider';
import { ConfigProvider } from '../../../src/common/providers/configProvider';
import { waitFor } from '..';

// The colours that the colour provider draws, beside the ones it returns. VS Code does not say which
// decorations an editor shows, and its editors are frozen: here the provider gets, in place of each
// visible editor, one that inherits from it and keeps what is drawn on it. The extension, which runs
// here too, gets them as well: the documents are in YAML, whose colours it is not asked for.
suite('Colours in the editors', () => {
    type Drawn = Map<vscode.TextEditorDecorationType, readonly vscode.DecorationOptions[]>;

    const drawnOn = new WeakMap<vscode.TextEditor, Drawn>();
    const watched = new WeakMap<vscode.TextEditor, vscode.TextEditor>();
    const disposed = new WeakSet<vscode.TextEditorDecorationType>();
    const looks = new WeakMap<vscode.TextEditorDecorationType, vscode.DecorationRenderOptions>();
    const disposables: vscode.Disposable[] = [];

    /** The editor that the provider gets in place of `editor`: the same one each time. */
    function watch(editor: vscode.TextEditor): vscode.TextEditor {
        let watching = watched.get(editor);
        if (!watching) {
            const drawn: Drawn = new Map();
            watching = Object.create(editor, {
                setDecorations: {
                    value: (
                        type: vscode.TextEditorDecorationType,
                        options: vscode.DecorationOptions[]
                    ) => {
                        drawn.set(type, options);
                        editor.setDecorations(type, options);
                    },
                },
            }) as vscode.TextEditor;
            drawnOn.set(watching, drawn);
            watched.set(editor, watching);
        }
        return watching;
    }

    setup(() => {
        const real = Object.getOwnPropertyDescriptors(vscode.window);
        sinon
            .stub(vscode.window, 'visibleTextEditors')
            .get(() => (real.visibleTextEditors.get!() as vscode.TextEditor[]).map(watch));
        sinon.stub(vscode.window, 'activeTextEditor').get(() => {
            const active = real.activeTextEditor.get!() as vscode.TextEditor | undefined;
            return active && watch(active);
        });
        // A type that is disposed goes from every editor, which is not told.
        const createType = vscode.window.createTextEditorDecorationType;
        sinon.stub(vscode.window, 'createTextEditorDecorationType').callsFake((options) => {
            const type = createType(options);
            const watching = Object.create(type, {
                dispose: {
                    value: () => {
                        disposed.add(watching);
                        type.dispose();
                    },
                },
            }) as vscode.TextEditorDecorationType;
            looks.set(watching, options);
            return watching;
        });
    });

    teardown(async () => {
        disposables.splice(0).forEach((disposable) => disposable.dispose());
        sinon.restore();
        // In a test run VS Code asks nothing: it closes without saving.
        await vscode.window.tabGroups.close(
            vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs)
        );
    });

    /** Shows a new document of these rows in a column, and makes its editor the active one. */
    async function open(rows: string[], viewColumn: vscode.ViewColumn) {
        const document = await vscode.workspace.openTextDocument({
            language: 'yaml',
            content: rows.join('\n'),
        });
        return show(document, { viewColumn });
    }

    async function show(
        document: vscode.TextDocument,
        options: vscode.TextDocumentShowOptions
    ): Promise<vscode.TextEditor> {
        return watch(
            await vscode.window.showTextDocument(document, { preview: false, ...options })
        );
    }

    async function write(document: vscode.TextDocument, text: string): Promise<void> {
        const edit = new vscode.WorkspaceEdit();
        edit.replace(document.uri, document.validateRange(new vscode.Range(0, 0, 999, 0)), text);
        assert.ok(await vscode.workspace.applyEdit(edit));
    }

    /** What is under each colour drawn on the editor: its row, then its text. */
    function coloursOn(editor: vscode.TextEditor): string[] {
        return [...drawnOn.get(editor)!]
            .flatMap(([type, options]) => (disposed.has(type) ? [] : options))
            .map(({ range }) => `${range.start.line} ${editor.document.getText(range)}`)
            .sort();
    }

    /** The colour of the characters of each colour drawn on the editor. */
    function charactersOn(editor: vscode.TextEditor) {
        return [...drawnOn.get(editor)!.keys()]
            .filter((type) => !disposed.has(type))
            .map((type) => looks.get(type)!.color);
    }

    test('with two files side by side, each editor has the colours of its own file', async () => {
        const left = await open(['Left:', "  Display: '<#ff0000>Left'"], vscode.ViewColumn.One);
        const right = await open(
            ['# a row', 'Right:', "  Display: '<#00ff00>Right'"],
            vscode.ViewColumn.Two
        );

        // VS Code asks for the colours of every file it shows, as when the extension starts.
        disposables.push(vscode.languages.registerColorProvider('yaml', scribeColorProvider));

        const expected = { left: ['1 #ff0000'], right: ['2 #00ff00'] };
        const drawn = await waitFor(
            'each editor to have the colours of its file',
            () => ({ left: coloursOn(left), right: coloursOn(right) }),
            (found) => isDeepStrictEqual(found, expected)
        );
        assert.deepStrictEqual(drawn, expected);
    });

    test('a file in two editors has its colours in both, and loses the old ones in both', async () => {
        const one = await open(["Name: '<#ff0000>Red<#0000ff>Blue'"], vscode.ViewColumn.One);
        const { document } = one;
        const two = await show(document, { viewColumn: vscode.ViewColumn.Two });
        const both = () => [coloursOn(one), coloursOn(two)];

        scribeColorProvider.provideDocumentColors(document);
        assert.deepStrictEqual(both(), [
            ['0 #0000ff', '0 #ff0000'],
            ['0 #0000ff', '0 #ff0000'],
        ]);

        await write(document, "Name: '<#00ff00>Red<#0000ff>Blue'");
        scribeColorProvider.provideDocumentColors(document);
        assert.deepStrictEqual(both(), [
            ['0 #0000ff', '0 #00ff00'],
            ['0 #0000ff', '0 #00ff00'],
        ]);

        await write(document, 'Name: Red, Blue');
        scribeColorProvider.provideDocumentColors(document);
        assert.deepStrictEqual(both(), [[], []]);
    });

    test('a file that was not on screen when its colours were asked for has them once shown', async () => {
        const { document } = await open(["Hidden: '<#ff0000>Hidden'"], vscode.ViewColumn.One);
        const other = await open(['# a row', "Other: '<#00ff00>Other'"], vscode.ViewColumn.One);
        scribeColorProvider.provideDocumentColors(other.document);
        scribeColorProvider.provideDocumentColors(document);
        assert.deepStrictEqual(coloursOn(other), ['1 #00ff00']);

        // Shown beside the other, which stays the active editor.
        const shown = await show(document, {
            viewColumn: vscode.ViewColumn.Two,
            preserveFocus: true,
        });
        await waitFor(
            'the editor of the file to have its colours',
            () => coloursOn(shown),
            (found) => isDeepStrictEqual(found, ['0 #ff0000'])
        );
        assert.deepStrictEqual(coloursOn(other), ['1 #00ff00']);
    });

    test('a change of colorProviderOptions takes the colours off every editor', async () => {
        const one = await open(["One: '<#ff0000>One'"], vscode.ViewColumn.One);
        const two = await show(one.document, { viewColumn: vscode.ViewColumn.Two });
        const three = await open(["Three: '<#00ff00>Three'"], vscode.ViewColumn.Three);
        const all = () => [one, two, three].map(coloursOn);
        scribeColorProvider.provideDocumentColors(one.document);
        scribeColorProvider.provideDocumentColors(three.document);
        assert.deepStrictEqual(all(), [['0 #ff0000'], ['0 #ff0000'], ['0 #00ff00']]);

        ConfigProvider.registry.colorProviderOptions.reset();
        assert.deepStrictEqual(all(), [[], [], []]);

        // Asked again, they come back, with the new options.
        scribeColorProvider.provideDocumentColors(one.document);
        scribeColorProvider.provideDocumentColors(three.document);
        assert.deepStrictEqual(all(), [['0 #ff0000'], ['0 #ff0000'], ['0 #00ff00']]);
    });

    test('a change of colorProviderOptions gives each editor its colours back, in the new look', async () => {
        const left = await open(["Left: '<#ff0000>Left'"], vscode.ViewColumn.One);
        const right = await open(['# a row', "Right: '<#00ff00>Right'"], vscode.ViewColumn.Two);
        const both = () => ({ left: coloursOn(left), right: coloursOn(right) });
        const own = { left: ['0 #ff0000'], right: ['1 #00ff00'] };
        disposables.push(registerScribeColorProvider('yaml'));
        await waitFor('each editor to have its colours', both, (found) =>
            isDeepStrictEqual(found, own)
        );
        assert.deepStrictEqual(charactersOn(left), ['rgba(255, 255, 255, 0.8)']);

        const settings = vscode.workspace.getConfiguration('MythicScribe');
        await settings.update(
            'colorProviderOptions',
            { charColor: 'same' },
            vscode.ConfigurationTarget.Global
        );
        try {
            ConfigProvider.registry.colorProviderOptions.reset();
            assert.deepStrictEqual(both(), { left: [], right: [] });

            await waitFor('each editor to have its colours back', both, (found) =>
                isDeepStrictEqual(found, own)
            );
            assert.deepStrictEqual(charactersOn(left), ['rgba(255, 0, 0, 0.8)']);
            assert.deepStrictEqual(charactersOn(right), ['rgba(0, 255, 0, 0.8)']);
        } finally {
            await settings.update(
                'colorProviderOptions',
                undefined,
                vscode.ConfigurationTarget.Global
            );
            ConfigProvider.registry.colorProviderOptions.reset();
        }
    });

    test('the colour provider stays ended after a change of colorProviderOptions', async () => {
        // Written as MythicMobs does: VS Code itself finds no colour in it.
        const { document } = await open(['Color: 255,0,0'], vscode.ViewColumn.One);
        const colours = () =>
            vscode.commands.executeCommand<vscode.ColorInformation[]>(
                'vscode.executeDocumentColorProvider',
                document.uri
            );
        const registered = registerScribeColorProvider('yaml');
        disposables.push(registered);
        ConfigProvider.registry.colorProviderOptions.reset();
        assert.strictEqual((await colours()).length, 1);

        registered.dispose();
        assert.strictEqual((await colours()).length, 0, 'the provider is still registered');

        ConfigProvider.registry.colorProviderOptions.reset();
        assert.strictEqual((await colours()).length, 0, 'the provider is registered again');
    });
});
