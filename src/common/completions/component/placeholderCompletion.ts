import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { parseWrittenPlaceholder, ScribePlaceholderRoot } from '@common/datasets/ScribePlaceholder';
import { checkShouldPrefixComplete } from '@common/schemas/resolution/helpers';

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

                if (checkShouldPrefixComplete(document, position, context, ['.'], 0)) {
                    const lineText = document
                        .lineAt(position.line)
                        .text.substring(0, position.character);
                    const lastLessThanIndex = lineText.lastIndexOf('<');
                    if (lastLessThanIndex === -1) {
                        return undefined;
                    }
                    const lastPointIndex = lineText.lastIndexOf('.');
                    if (lastPointIndex < lastLessThanIndex) {
                        return undefined;
                    }
                    const previousPlaceholder = lineText.substring(
                        lastLessThanIndex + 1,
                        lastPointIndex
                    );
                    const nodes = parseWrittenPlaceholder(previousPlaceholder);
                    // eslint-disable-next-line regexp/no-super-linear-move -- reads one row, so it is quadratic only in the length of that row
                    const segments = previousPlaceholder.replace(/\{.*\}/, '').split('.');
                    return nodes.length === segments.length
                        ? nodes[nodes.length - 1].generateCompletions()
                        : undefined;
                }

                return ScribePlaceholderRoot.generateCompletions();
            },
        },
        '<'
    );
}
