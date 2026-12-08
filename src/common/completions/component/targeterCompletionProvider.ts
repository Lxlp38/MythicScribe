import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { ScribeMechanicHandler } from '@common/datasets/ScribeMechanic';
import { toVsCompletionItem } from '@common/utils/vscodeValues';
import { checkShouldComplete, keysOfLinesIn } from '@common/schemas/resolution/helpers';

export function targeterCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                if (
                    !checkShouldComplete(
                        document,
                        position,
                        context,
                        keysOfLinesIn(document, 'mechanic'),
                        ['@']
                    )
                ) {
                    return undefined;
                }

                return ScribeMechanicHandler.registry.targeter.mechanicCompletions.map(
                    toVsCompletionItem
                );
            },
        },
        '@'
    );
}
