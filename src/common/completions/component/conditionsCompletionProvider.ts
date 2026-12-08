import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import * as yamlutils from '@common/utils/yamlutils';
import {
    getArgumentEnum,
    getConditionActions,
    isConditionAction,
} from '@common/datasets/conditionActions';
import { retriggerCompletionsCommand } from '@common/constants';
import { ScribeMechanicHandler } from '@common/datasets/ScribeMechanic';
import { toVsCompletionItem } from '@common/utils/vscodeValues';
import {
    checkShouldKeyComplete,
    getCharBefore,
    keysOfLinesIn,
} from '@common/schemas/resolution/helpers';

import { addMetaskillsToConditionLine } from './inlinemetaskillCompletionProvider';

/** The conditions of a line below a key of conditions. */
export function conditionCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                if (
                    !checkShouldKeyComplete(
                        document,
                        position,
                        keysOfLinesIn(document, 'condition')
                    )
                ) {
                    return undefined;
                }
                return getConditionCompletionItems(document, position, context);
            },
        },
        '-',
        ' ',
        '(',
        '|',
        '&',
        ')'
    );
}

function getConditionCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.CompletionContext
) {
    const charBefore = getCharBefore(document, position, 2);
    if (charBefore.length === 0 || charBefore[1] === '{') {
        return undefined;
    }

    const lineBefore = document.getText(
        new vscode.Range(position.with({ character: 0 }), position)
    );
    const wordBefore = yamlutils.getWordBeforePosition(document, position);

    const completionItems: vscode.CompletionItem[] = [];
    if (isConditionAction(wordBefore)) {
        if (getArgumentEnum(wordBefore) === 'metaskill') {
            addMetaskillsToConditionLine(completionItems);
            return completionItems;
        }
        addOperatorsToConditionLine(completionItems);
        return completionItems;
    }

    if (!['- ', '( ', '| ', '& '].includes(charBefore)) {
        if ([') ', '} '].includes(charBefore) || endsWithCondition(lineBefore)) {
            if (!isConditionAction(wordBefore)) {
                addConditionActionsToConditionLine(completionItems);
            }
            addOperatorsToConditionLine(completionItems);

            return completionItems;
        }
        return undefined;
    }

    handleBracketsCompletions(document.lineAt(position.line).text, completionItems, context);

    completionItems.push(
        ...ScribeMechanicHandler.registry.condition.mechanicCompletions.map(toVsCompletionItem)
    );
    return completionItems;
}

/**
 * Whether `line` ends with a condition and a space: a word, perhaps with braces after it. The
 * same rows as `/\w+(\{.*\})?\s$/`, in one pass where that regex rescans the row from every word.
 */
function endsWithCondition(line: string): boolean {
    return /\w\s$/.test(line) || (/\}\s$/.test(line) && /\w\{/.test(line.slice(0, -2)));
}

function handleBracketsCompletions(
    line: string,
    completionItems: vscode.CompletionItem[],
    context: vscode.CompletionContext
) {
    let space = ' ';

    if (
        context.triggerKind === vscode.CompletionTriggerKind.Invoke &&
        context.triggerCharacter === undefined
    ) {
        space = '';
    }
    if (
        context.triggerKind === vscode.CompletionTriggerKind.TriggerCharacter &&
        context.triggerCharacter === ' '
    ) {
        space = '';
    }

    const openBraceCompletion = new vscode.CompletionItem('(', vscode.CompletionItemKind.Function);
    openBraceCompletion.kind = vscode.CompletionItemKind.Function;
    openBraceCompletion.insertText = new vscode.SnippetString(space + '( $0 )');
    openBraceCompletion.command = retriggerCompletionsCommand;
    completionItems.push(openBraceCompletion);

    const openBraceCount = (line.match(/\(/g) || []).length;
    const closeBraceCount = (line.match(/\)/g) || []).length;
    if (openBraceCount > closeBraceCount) {
        const closeBraceCompletion = new vscode.CompletionItem(
            ')',
            vscode.CompletionItemKind.Function
        );
        closeBraceCompletion.kind = vscode.CompletionItemKind.Function;
        closeBraceCompletion.insertText = new vscode.SnippetString(') $0');
        closeBraceCompletion.command = retriggerCompletionsCommand;
        completionItems.push(closeBraceCompletion);
    }
}

function addOperatorsToConditionLine(completionItems: vscode.CompletionItem[]) {
    const completionItem1 = new vscode.CompletionItem('&&', vscode.CompletionItemKind.Function);
    completionItem1.kind = vscode.CompletionItemKind.Function;
    completionItem1.insertText = new vscode.SnippetString('&& $0');
    completionItem1.command = retriggerCompletionsCommand;
    const completionItem2 = new vscode.CompletionItem('||', vscode.CompletionItemKind.Function);
    completionItem2.kind = vscode.CompletionItemKind.Function;
    completionItem2.insertText = new vscode.SnippetString('|| $0');
    completionItem2.command = retriggerCompletionsCommand;
    completionItems.push(completionItem1);
    completionItems.push(completionItem2);
}

function addConditionActionsToConditionLine(completionItems: vscode.CompletionItem[]) {
    getConditionActions().forEach((key: string) => {
        const completionItem = new vscode.CompletionItem(key, vscode.CompletionItemKind.Function);
        completionItem.kind = vscode.CompletionItemKind.Function;
        completionItem.insertText = new vscode.SnippetString(key + ' $0');
        completionItem.command = retriggerCompletionsCommand;
        completionItems.push(completionItem);
    });
}
