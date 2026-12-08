import * as vscode from 'vscode';
import { getFileType } from '@core/fileType';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { retriggerCompletionsCommand } from '@common/constants';
import { checkShouldPrefixComplete } from '@common/schemas/resolution/helpers';
import { fromVsUri } from '@common/utils/vscodeValues';

import { MythicMechanic, ScribeMechanicHandler } from '../../../core/datasets/ScribeMechanic';
import * as yamlutils from '../../utils/yamlutils';

/** The Triggers of a line, by the key above it in the Schema of the file type. */
export function triggerfileCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                const type = getFileType(fromVsUri(document.uri));
                if (!type?.schema) {
                    return undefined;
                }
                const keys = yamlutils.getParentKeys(document, position);
                const types = keys[0] && type.triggerTypes.get(keys[0].key);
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
