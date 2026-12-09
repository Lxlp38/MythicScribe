import * as assert from 'assert';

import * as vscode from 'vscode';

import { lineCommentCompletionProvider } from '../../../src/common/completions/component/lineCommentCompletionProvider';
import { extensionSettings } from '../../../src/common/providers/configProvider';
import { setSettings } from '../../../src/core/settings';
import { useShippedFileTypes } from '../../core/shippedDatasets';
import { completionProviderOf, newFile } from '../editorProviders';

suite('Completions of the line comment', () => {
    suiteSetup(() => {
        useShippedFileTypes();
        setSettings(extensionSettings);
    });

    /** The names offered at the end of the text, after the character typed last. */
    async function offered(content: string, folder?: string): Promise<string[] | undefined> {
        const document = await newFile(content, folder);
        const items = await completionProviderOf(
            lineCommentCompletionProvider
        ).provideCompletionItems(
            document,
            document.lineAt(document.lineCount - 1).range.end,
            new vscode.CancellationTokenSource().token,
            {
                triggerKind: vscode.CompletionTriggerKind.TriggerCharacter,
                triggerCharacter: content[content.length - 1],
            }
        );
        if (!items) {
            return undefined;
        }
        return (Array.isArray(items) ? items : items.items).map((item) => item.label.toString());
    }

    test('after the tag, every Check is offered', async () => {
        assert.deepStrictEqual(await offered('a:\n  # mythicscribe-disable-next-line '), [
            'duplicate-template',
            'duplicate-entry',
            'missing-node',
            'unknown-name',
            'disabled-plugin-name',
        ]);
    });

    test('after a comma, the Checks that the comment does not name yet', async () => {
        assert.deepStrictEqual(
            await offered('a:\n  # mythicscribe-disable-next-line missing-node,'),
            ['duplicate-template', 'duplicate-entry', 'unknown-name', 'disabled-plugin-name']
        );
    });

    test('each says what its Check reports', async () => {
        const document = await newFile('a:\n  # mythicscribe-disable-next-line ');
        const items = (await completionProviderOf(
            lineCommentCompletionProvider
        ).provideCompletionItems(
            document,
            document.lineAt(1).range.end,
            new vscode.CancellationTokenSource().token,
            { triggerKind: vscode.CompletionTriggerKind.Invoke, triggerCharacter: undefined }
        )) as vscode.CompletionItem[];
        const missing = items.find((item) => item.label === 'missing-node');
        assert.match((missing?.documentation as vscode.MarkdownString).value, /no file defines/);
    });

    test('nothing is offered on another row, or in a file with no Nodes', async () => {
        assert.strictEqual(await offered('a:\n  # a comment '), undefined);
        assert.strictEqual(
            await offered('# mythicscribe-disable-next-line ', 'NoSuchFolder/'),
            undefined
        );
    });
});
