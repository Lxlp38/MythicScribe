import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { MythicAttribute } from '@common/datasets/ScribeMechanic';
import type { EnumDatasetValue } from '@common/datasets/types/Enum';
import { retriggerCompletionsCommand } from '@common/constants';
import { ConfigProvider } from '@common/providers/configProvider';
import {
    checkShouldPrefixComplete,
    getCharBefore,
    getEnumCompletion,
} from '@common/schemas/resolution/helpers';
import { readMechanicLineAt } from '@common/mechanicLine';

export function attributeCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                if (!checkShouldPrefixComplete(document, position, context, ['{', ';'], 1)) {
                    return undefined;
                }

                const charBefore = getCharBefore(document, position, 2);
                if (charBefore === ';;' || charBefore === '{;') {
                    const edit = new vscode.WorkspaceEdit();
                    edit.delete(
                        document.uri,
                        new vscode.Range(position.translate(0, -1), position)
                    );
                    await vscode.workspace.applyEdit(edit);
                    vscode.commands.executeCommand(retriggerCompletionsCommand.command);
                    return undefined;
                } else if (charBefore === '- ') {
                    return undefined;
                }

                const line = readMechanicLineAt(document, position);
                const mechanic = line?.on === 'attribute' ? line.object?.mechanic : undefined;
                if (!mechanic) {
                    return null;
                }

                const attributes = mechanic.getAttributes();
                let index = 10000;

                const attributeAliasUsedInCompletions = ConfigProvider.registry.generic.get(
                    'attributeAliasUsedInCompletions'
                );

                const completionItems: vscode.CompletionItem[] = [];

                attributes.forEach((attribute: MythicAttribute) => {
                    let mainname: string;
                    let aliases: string[];

                    function finalizeAttributeAliases() {
                        const aliases = [mainname];
                        attribute.name.forEach((name: string) => {
                            if (name !== mainname) {
                                aliases.push(name);
                            }
                        });
                        return aliases;
                    }

                    switch (attributeAliasUsedInCompletions) {
                        case 'shorter':
                            mainname = attribute.name.reduce((a: string, b: string) =>
                                a.length < b.length ? a : b
                            );
                            aliases = finalizeAttributeAliases();
                            break;
                        case 'longer':
                            mainname = attribute.name.reduce((a: string, b: string) =>
                                a.length > b.length ? a : b
                            );
                            aliases = finalizeAttributeAliases();
                            break;
                        default:
                            mainname = attribute.name[0];
                            aliases = attribute.name;
                    }

                    const completionItem = new vscode.CompletionItem(
                        mainname,
                        vscode.CompletionItemKind.Field
                    );

                    completionItem.insertText = new vscode.SnippetString(mainname + '=');
                    completionItem.label = `${aliases.join(', ')}`;
                    completionItem.detail = `${attribute.description}`;
                    completionItem.sortText = index.toString();

                    if (attribute.enum) {
                        completionItem.command = retriggerCompletionsCommand;
                    }

                    index++;
                    completionItems.push(completionItem);
                });

                return completionItems;
            },
        },
        '{',
        ';'
    );
}

export function attributeValueCompletionProvider() {
    const attributeValueCompletionProvider = mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                if (!checkShouldPrefixComplete(document, position, context, ['=', ','])) {
                    return undefined;
                }

                const line = readMechanicLineAt(document, position);
                const attributeInfo = line?.on === 'value' ? line.attribute?.attribute : undefined;

                if (!attributeInfo || !attributeInfo.enum) {
                    return undefined;
                }

                const completionItems: vscode.CompletionItem[] = [];
                attributeInfo.enum.getDataset().forEach((value: EnumDatasetValue, key: string) => {
                    completionItems.push(getEnumCompletion(value, key));
                });

                return completionItems;
            },
        },
        '=',
        ','
    );
    return attributeValueCompletionProvider;
}
