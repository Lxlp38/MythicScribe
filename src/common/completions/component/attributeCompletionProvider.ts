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
import type { attributeAliasUsedInCompletions } from '@common/packageData';

/**
 * The name an attribute's completion inserts, and the names its label lists, per the setting
 * `attributeAliasUsedInCompletions`. Undefined for an attribute with no names.
 */
export function attributeCompletionNames(
    names: string[],
    setting: attributeAliasUsedInCompletions | undefined
): { mainname: string; names: string[] } | undefined {
    if (names.length === 0) {
        return undefined;
    }
    let mainname: string;
    switch (setting) {
        case 'shorter':
            mainname = names.reduce((a, b) => (a.length < b.length ? a : b), names[0]);
            break;
        case 'longer':
            mainname = names.reduce((a, b) => (a.length > b.length ? a : b), names[0]);
            break;
        default:
            return { mainname: names[0], names: [...names] };
    }
    return { mainname, names: [mainname, ...names.filter((name) => name !== mainname)] };
}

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
                    const completionNames = attributeCompletionNames(
                        attribute.name,
                        attributeAliasUsedInCompletions
                    );
                    if (!completionNames) {
                        return;
                    }
                    const { mainname, names } = completionNames;

                    const completionItem = new vscode.CompletionItem(
                        mainname,
                        vscode.CompletionItemKind.Field
                    );

                    completionItem.insertText = new vscode.SnippetString(mainname + '=');
                    completionItem.label = `${names.join(', ')}`;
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
