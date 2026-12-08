import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import * as yamlutils from '@common/utils/yamlutils';
import { getFileType } from '@common/fileType';
import { LineObjectKind } from '@common/mechanicLine';
import { retriggerCompletionsCommand } from '@common/constants';
import {
    getCharBefore,
    isInComment,
    isUnderMechanicKey,
    readMechanicLineAt,
} from '@common/schemas/resolution/helpers';
import { fromVsUri } from '@common/utils/vscodeValues';

export function mechaniclineCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(document: vscode.TextDocument, position: vscode.Position) {
                if (isInComment(document, position)) {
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

                if (!isUnderMechanicKey(document, position)) {
                    return undefined;
                }

                const charBefore = getCharBefore(document, position, 1);
                if (charBefore !== ' ') {
                    return undefined;
                }

                const here = readMechanicLineAt(document, position);
                const objects = here?.on === 'line' ? (here.objects ?? []) : [];
                if (objects.length === 0) {
                    return undefined;
                }
                const has = (type: LineObjectKind) =>
                    objects.some((object) => object.type === type);

                const completionItems: vscode.CompletionItem[] = [];

                const completionItem = new vscode.CompletionItem(
                    '?',
                    vscode.CompletionItemKind.Function
                );
                completionItem.detail = 'Add a condition to the mechanic line';
                completionItem.kind = vscode.CompletionItemKind.Function;
                completionItem.command = retriggerCompletionsCommand;
                completionItems.push(completionItem);

                if (has('inlinecondition')) {
                    return completionItems;
                }

                if (!has('targeter')) {
                    const completionItem = new vscode.CompletionItem(
                        '@',
                        vscode.CompletionItemKind.Function
                    );
                    completionItem.detail = 'Add a targeter to the mechanic line';
                    completionItem.kind = vscode.CompletionItemKind.Function;
                    completionItem.command = retriggerCompletionsCommand;
                    completionItems.push(completionItem);
                }

                if (!has('trigger') && getFileType(fromVsUri(document.uri))?.key !== 'metaskill') {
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
