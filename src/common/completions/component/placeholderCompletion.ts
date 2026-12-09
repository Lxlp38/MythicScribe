import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { placeholderCompletionsAt } from '@core/datasets/ScribePlaceholder';
import { checkShouldPrefixComplete } from '@common/schemas/resolution/helpers';
import { toVsCompletionItem } from '@common/utils/vscodeValues';

export function placeholderCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                if (!checkShouldPrefixComplete(document, position, context, ['<', '.'], 0)) {
                    return undefined;
                }
                return placeholderCompletionsAt(
                    document.lineAt(position.line).text,
                    position.character
                )?.map(toVsCompletionItem);
            },
        },
        '<'
    );
}
