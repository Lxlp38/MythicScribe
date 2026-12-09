import * as vscode from 'vscode';
import { completionsAt } from '@core/completions';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { getDefaultIndentation } from '@common/utils/yamlutils';
import { fileTypeOf, fromVsUri, toVsCompletionItem } from '@common/utils/vscodeValues';

/** The options of the Schema of the document's file type, and the values that go after them. */
export function genericFileCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                return completionsAt(
                    document.getText(),
                    document.offsetAt(position),
                    fileTypeOf(document),
                    context.triggerCharacter,
                    { uri: fromVsUri(document.uri), indent: getDefaultIndentation() }
                )?.map(toVsCompletionItem);
            },
        },
        '\n'
    );
}
