import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import * as yamlutils from '@common/utils/yamlutils';
import { getFileType } from '@common/fileType';
import { getMechanicLine } from '@common/utils/yamlutils';
import { keysOfLinesIn } from '@common/mechanicLine';
import { retriggerCompletionsCommand } from '@common/constants';
import { getCharBefore } from '@common/schemas/resolution/helpers';
import { isAfterComment } from '@common/schemas/schemaElement';

export function mechaniclineCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(document: vscode.TextDocument, position: vscode.Position) {
                if (isAfterComment(document.lineAt(position.line).text, position.character)) {
                    return undefined;
                }

                const previusSpecialSymbol = yamlutils.previousSymbol(
                    yamlutils.PreviousSymbolRegexes.default,
                    document,
                    position
                );
                if (['{', ';', '='].includes(previusSpecialSymbol)) {
                    return undefined;
                }

                const keys = yamlutils.getParentKeys(document, position);
                if (!keys[0] || !keysOfLinesIn(document, 'mechanic').includes(keys[0].key)) {
                    return undefined;
                }

                const charBefore = getCharBefore(document, position, 1);
                if (charBefore !== ' ') {
                    return undefined;
                }

                const mechanicLine = getMechanicLine(document, position.line);
                if (mechanicLine.size === 0) {
                    return undefined;
                }

                const completionItems: vscode.CompletionItem[] = [];

                const completionItem = new vscode.CompletionItem(
                    '?',
                    vscode.CompletionItemKind.Function
                );
                completionItem.detail = 'Add a condition to the mechanic line';
                completionItem.kind = vscode.CompletionItemKind.Function;
                completionItem.command = retriggerCompletionsCommand;
                completionItems.push(completionItem);

                if (mechanicLine.has('conditions')) {
                    return completionItems;
                }

                if (!mechanicLine.has('targeter')) {
                    const completionItem = new vscode.CompletionItem(
                        '@',
                        vscode.CompletionItemKind.Function
                    );
                    completionItem.detail = 'Add a targeter to the mechanic line';
                    completionItem.kind = vscode.CompletionItemKind.Function;
                    completionItem.command = retriggerCompletionsCommand;
                    completionItems.push(completionItem);
                }

                if (
                    !mechanicLine.has('trigger') &&
                    getFileType(document.uri)?.key !== 'metaskill'
                ) {
                    const completionItem = new vscode.CompletionItem(
                        '~',
                        vscode.CompletionItemKind.Function
                    );
                    completionItem.detail = 'Add a trigger to the mechanic line';
                    completionItem.kind = vscode.CompletionItemKind.Function;
                    completionItem.command = retriggerCompletionsCommand;
                    completionItems.push(completionItem);
                }

                return completionItems;
            },
        },
        ' '
    );
}
