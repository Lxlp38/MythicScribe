import * as vscode from 'vscode';
import { retriggerCompletionsCommand } from '@common/constants';
import { checkShouldPrefixComplete } from '@common/schemas/resolution/helpers';

import { MythicMechanic, ScribeMechanicHandler } from '../../datasets/ScribeMechanic';
import * as yamlutils from '../../utils/yamlutils';

export function triggerfileCompletionProvider(
    /** The keys whose lines run on Triggers -> the types of those. */
    triggerTypes: Map<string, string[]>
) {
    return vscode.languages.registerCompletionItemProvider(
        ['mythicscript', 'yaml'],
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                const keys = yamlutils.getParentKeys(document, position);
                const types = keys[0] && triggerTypes.get(keys[0].key);
                if (!types) {
                    return undefined;
                }

                if (!checkShouldPrefixComplete(document, position, context, ['~'])) {
                    return undefined;
                }

                const completionItems: vscode.CompletionItem[] = [];

                ScribeMechanicHandler.registry.trigger
                    .getMechanics()
                    .filter((item: MythicMechanic) =>
                        item.implements?.some((type) => types.includes(type))
                    )
                    .forEach((item: MythicMechanic) => {
                        item.name.forEach((name: string) => {
                            const completionItem = new vscode.CompletionItem(
                                name,
                                vscode.CompletionItemKind.Function
                            );
                            completionItem.detail = `${item.description}`;
                            completionItem.insertText = new vscode.SnippetString(name + ' $0');
                            completionItem.command = retriggerCompletionsCommand;
                            completionItems.push(completionItem);
                        });
                    });
                return completionItems;
            },
        },
        '~'
    );
}
