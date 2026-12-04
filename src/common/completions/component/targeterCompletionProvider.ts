import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { keysOfLinesIn } from '@common/mechanicLine';
import { ScribeMechanicHandler } from '@common/datasets/ScribeMechanic';
import { checkShouldComplete } from '@common/schemas/resolution/helpers';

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

                const completionItems = ScribeMechanicHandler.registry.targeter.mechanicCompletions;

                return completionItems;
            },
        },
        '@'
    );
}
