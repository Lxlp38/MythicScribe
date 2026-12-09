import * as assert from 'assert';

import * as vscode from 'vscode';

import { extensionSettings } from '../../../src/common/providers/configProvider';
import { setSettings } from '../../../src/core/settings';
import { placeholderCompletionProvider } from '../../../src/common/completions/component/placeholderCompletion';
import {
    initializeMetaKeywords,
    initializePlaceholders,
} from '../../../src/core/datasets/ScribePlaceholder';
import { MetaKeyword } from '../../../src/core/datasets/types/Placeholder';
import { useShippedFileTypes } from '../../core/shippedDatasets';
import { completionProviderOf, newFile } from '../editorProviders';

function metaKeyword(keyword: string, originType: string, returnType: string): MetaKeyword {
    return { keyword, originType, returnType, returnValue: '' };
}

/** The labels a provider offers at the end of the text. */
async function labelsAtEnd(
    register: () => vscode.Disposable,
    content: string,
    triggerCharacter?: string,
    folder?: string
): Promise<string[] | undefined> {
    const items = await itemsAtEnd(register, content, triggerCharacter, folder);
    return items?.map((item) => item.label.toString());
}

/** The completions a provider offers at the end of the text. */
async function itemsAtEnd(
    register: () => vscode.Disposable,
    content: string,
    triggerCharacter?: string,
    folder?: string
): Promise<vscode.CompletionItem[] | undefined> {
    const document = await newFile(content, folder);
    const items = await completionProviderOf(register).provideCompletionItems(
        document,
        // Not an offset: the file may have Windows line ends.
        document.lineAt(document.lineCount - 1).range.end,
        new vscode.CancellationTokenSource().token,
        {
            triggerKind: triggerCharacter
                ? vscode.CompletionTriggerKind.TriggerCharacter
                : vscode.CompletionTriggerKind.Invoke,
            triggerCharacter,
        }
    );
    if (!items) {
        return undefined;
    }
    return Array.isArray(items) ? items : items.items;
}

suite('Component Completions', () => {
    suiteSetup(() => {
        useShippedFileTypes();
        setSettings(extensionSettings);
    });

    suite('Placeholders', () => {
        suiteSetup(async () => {
            await initializePlaceholders({
                'caster.var.[VariableName]': { aliases: [], description: '', returnType: 'ALL' },
            });
            await initializeMetaKeywords([
                metaKeyword('indexof{value=[String]}', 'STRING', 'INTEGER'),
                metaKeyword('remove{value=text}', 'STRING', 'STRING'),
                metaKeyword('formatted', 'ALL', 'STRING'),
                metaKeyword('uppercase', 'STRING', 'STRING'),
                metaKeyword('abs', 'INTEGER', 'INTEGER'),
            ]);
        });

        test('after two Meta keywords with arguments, the Meta keywords of what the last returns complete', async () => {
            const labels = await labelsAtEnd(
                placeholderCompletionProvider,
                'test:\n  Skills:\n  - message{m=<caster.var.x.indexof{value=a}.formatted.remove{value=b}.',
                '.'
            );
            assert.ok(labels?.includes('uppercase'), labels?.join());
            assert.ok(!labels?.includes('abs'), labels?.join());
        });
    });
});
