import * as assert from 'assert';

import * as vscode from 'vscode';
import * as sinon from 'sinon';
import { type CompletionItem, InsertTextFormat } from 'vscode-languageserver-types';

import { extensionSettings } from '../../../src/common/providers/configProvider';
import { registerProviders } from '../../../src/common/providers/registerProviders';
import { editorIndent, fileTypeOf, fromVsUri } from '../../../src/common/utils/vscodeValues';
import { completionsAt, completionTriggerCharacters } from '../../../src/core/completions';
import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { setSchemaDatasets } from '../../../src/core/datasets/schemaDatasets';
import { setSettings } from '../../../src/core/settings';
import { useShippedFileTypes } from '../../core/shippedDatasets';
import { newFile } from '../editorProviders';

/*
 * The one completion provider hands VS Code what `completionsAt` gives: what each family offers
 * is tested in the core (`test/core/suite/completions.test.ts`). The provider's own work is the
 * conversion, and the deletion of a second `;` before it asks again.
 */

/** An item as the user sees it. */
interface Shown {
    label: string;
    detail?: string;
    documentation?: string;
    insertText: string;
    snippet: boolean;
    /** What it replaces, when it says: `line:column-line:column`. */
    range?: string;
    command?: string;
}

function rangeText(range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
}): string {
    return `${range.start.line}:${range.start.character}-${range.end.line}:${range.end.character}`;
}

/** An item of VS Code as the user sees it. */
function shownOfVs(item: vscode.CompletionItem): Shown {
    const label = typeof item.label === 'string' ? item.label : item.label.label;
    const text = item.insertText ?? label;
    const range = item.range && 'replacing' in item.range ? item.range.replacing : item.range;
    const documentation = item.documentation;
    return {
        label,
        ...(item.detail && { detail: item.detail }),
        ...(documentation && {
            documentation: typeof documentation === 'string' ? documentation : documentation.value,
        }),
        insertText: typeof text === 'string' ? text : text.value,
        snippet: text instanceof vscode.SnippetString,
        ...(range && { range: rangeText(range) }),
        ...(item.command && { command: item.command.command }),
    };
}

/** An item of the core as the user sees it: its edit's text, else its own, else its label. */
function shownOfCore(item: CompletionItem): Shown {
    const edit = item.textEdit && 'range' in item.textEdit ? item.textEdit : undefined;
    const documentation = item.documentation;
    return {
        label: item.label,
        ...(item.detail && { detail: item.detail }),
        ...(documentation && {
            documentation: typeof documentation === 'string' ? documentation : documentation.value,
        }),
        insertText: edit?.newText ?? item.insertText ?? item.label,
        snippet: item.insertTextFormat === InsertTextFormat.Snippet,
        ...(edit && { range: rangeText(edit.range) }),
        ...(item.command && { command: item.command.command }),
    };
}

/** The completion providers that `registerProviders` registers, caught instead of registered. */
function registeredCompletionProviders() {
    const caught: { provider: vscode.CompletionItemProvider; triggerCharacters: string[] }[] = [];
    const none = { dispose: () => undefined };
    const sandbox = sinon.createSandbox();
    sandbox
        .stub(vscode.languages, 'registerCompletionItemProvider')
        .callsFake((_selector, provider, ...triggerCharacters) => {
            caught.push({ provider, triggerCharacters });
            return none;
        });
    // The other providers and listeners, which these tests do not ask.
    sandbox.stub(vscode.languages, 'registerHoverProvider').returns(none);
    sandbox.stub(vscode.languages, 'registerDefinitionProvider').returns(none);
    sandbox.stub(vscode.languages, 'registerCodeActionsProvider').returns(none);
    sandbox.stub(vscode.languages, 'setTextDocumentLanguage');
    sandbox.stub(vscode.workspace, 'onDidChangeTextDocument').returns(none);
    sandbox.stub(vscode.window, 'onDidChangeTextEditorSelection').returns(none);
    sandbox.stub(vscode.window, 'onDidChangeActiveTextEditor').returns(none);
    try {
        registerProviders();
    } finally {
        sandbox.restore();
    }
    return caught;
}

/** The items of the provider at the end of the document. */
async function providedAtEnd(
    provider: vscode.CompletionItemProvider,
    document: vscode.TextDocument,
    trigger?: string
): Promise<vscode.CompletionItem[]> {
    const answer = await provider.provideCompletionItems(
        document,
        // Not an offset: the file may have Windows line ends.
        document.lineAt(document.lineCount - 1).range.end,
        new vscode.CancellationTokenSource().token,
        {
            triggerKind: trigger
                ? vscode.CompletionTriggerKind.TriggerCharacter
                : vscode.CompletionTriggerKind.Invoke,
            triggerCharacter: trigger,
        }
    );
    return (Array.isArray(answer) ? answer : answer?.items) ?? [];
}

suite('The completion provider', () => {
    let provider: vscode.CompletionItemProvider;
    suiteSetup(() => {
        setSettings(extensionSettings);
        useShippedFileTypes();
        setSchemaDatasets([
            {
                name: 'mob',
                data: {
                    Flag: { type: 'boolean', description: '' },
                    Skills: { type: 'list', of: 'mechanic', description: '' },
                },
            },
        ]);
        ScribeMechanicHandler.replaceRegistries();
        ScribeMechanicHandler.registry.mechanic.addMechanic({
            plugin: 'CompletionProvider',
            class: 'damage',
            name: ['damage'],
            description: 'the damage',
            link: '',
            attributes: [{ name: ['amount', 'a'], description: 'how much', default_value: '' }],
        });
        provider = registeredCompletionProviders()[0].provider;
    });
    suiteTeardown(() => {
        ScribeMechanicHandler.replaceRegistries();
        setSchemaDatasets([]);
    });

    test('one is registered, with the trigger characters of every family', () => {
        const registered = registeredCompletionProviders();
        assert.strictEqual(registered.length, 1);
        assert.deepStrictEqual(registered[0].triggerCharacters, completionTriggerCharacters);
    });

    test('it gives what completionsAt gives, converted', async () => {
        const places: [string, string | undefined][] = [
            // Snippets that ask again.
            ['Pinned:\n', undefined],
            // Items that replace a range.
            ['Pinned:\n  Skills:\n  -', undefined],
            ['Pinned:\n  # mythicscribe-disable-next-line ', ' '],
            // Items with a detail and documentation.
            ['Pinned:\n  Skills:\n  - damage{', '{'],
        ];
        for (const [content, trigger] of places) {
            const document = await newFile(content);
            const expected = completionsAt(
                document.getText(),
                document.offsetAt(document.lineAt(document.lineCount - 1).range.end),
                fileTypeOf(document),
                trigger,
                { uri: fromVsUri(document.uri), indent: editorIndent() }
            );
            assert.ok(expected?.length, content);
            assert.deepStrictEqual(
                (await providedAtEnd(provider, document, trigger)).map(shownOfVs),
                expected.map(shownOfCore),
                content
            );
        }
    });

    test('after a second `;` in braces, it deletes it and gives nothing', async () => {
        const document = await newFile('Pinned:\n  Skills:\n  - damage{amount=1;;');
        assert.deepStrictEqual(await providedAtEnd(provider, document, ';'), []);
        assert.strictEqual(document.lineAt(2).text, '  - damage{amount=1;');
    });
});
