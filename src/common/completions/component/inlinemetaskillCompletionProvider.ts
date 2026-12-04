import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import * as yamlutils from '@common/utils/yamlutils';
import { keysOfLinesIn } from '@common/mechanicLine';
import { retriggerCompletionsCommand } from '@common/constants';
import { MythicNodeHandler } from '@common/mythicnodes/MythicNode';
import { getCharBefore } from '@common/schemas/resolution/helpers';

export function inlineMetaskillCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(document: vscode.TextDocument, position: vscode.Position) {
                const keys = yamlutils.getParentKeys(document, position);
                if (!keys[0] || !keysOfLinesIn(document, 'mechanic').includes(keys[0].key)) {
                    return undefined;
                }

                const lastTwoChars = getCharBefore(document, position, 2);
                if (lastTwoChars !== '=[') {
                    return undefined;
                }

                return [provideInlineMetaskillCompletion()];
            },
        },
        '['
    );
}

export function metaskillCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(document: vscode.TextDocument, position: vscode.Position) {
                const keys = yamlutils.getParentKeys(document, position);
                if (!keys[0] || !keysOfLinesIn(document, 'mechanic').includes(keys[0].key)) {
                    return undefined;
                }

                const lastChars = getCharBefore(document, position, 6);
                if (lastChars !== 'skill:') {
                    return undefined;
                }

                const completionItems: vscode.CompletionItem[] = [];
                addMetaskillsToConditionLine(completionItems, '{$0}');
                return completionItems;
            },
        },
        ':'
    );
}

function provideInlineMetaskillCompletion() {
    const indent = yamlutils.getDefaultIndentation();
    const indentation = ' '.repeat(indent);

    const completionItem = new vscode.CompletionItem(
        'Inline Metaskill',
        vscode.CompletionItemKind.Function
    );
    completionItem.detail = 'Generate the syntax for an inline metaskill';
    completionItem.kind = vscode.CompletionItemKind.Function;
    completionItem.insertText = new vscode.SnippetString(
        '\n' + indentation + '- $0\n' + indentation
    );
    completionItem.command = retriggerCompletionsCommand;

    return completionItem;
}

export function addMetaskillsToConditionLine(
    completionItems: vscode.CompletionItem[],
    string: string = ' $0'
) {
    MythicNodeHandler.registry.metaskill.getNodes().forEach((node) => {
        const completionItem = new vscode.CompletionItem(
            node.name.text,
            vscode.CompletionItemKind.Function
        );
        completionItem.kind = vscode.CompletionItemKind.Function;
        completionItem.insertText = new vscode.SnippetString(node.name.text + string);
        completionItem.command = retriggerCompletionsCommand;
        completionItems.push(completionItem);
    });
}

export function putSelectionInsideInlineMetaskill() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }

    const document = editor.document;
    const selection = new vscode.Range(
        new vscode.Position(editor.selection.start.line, 0),
        new vscode.Position(
            editor.selection.end.line,
            editor.selection.end.character === 0
                ? 0
                : document.lineAt(editor.selection.end.line).text.length
        )
    );
    const selectedText = document.getText(selection);
    const indent = yamlutils.getIndentation(document.lineAt(selection.start.line).text);
    const indentation = ' '.repeat(indent);

    const selectedLines = selectedText.split('\n');
    if (selectedLines[selectedLines.length - 1].trim() === '') {
        selectedLines.pop();
    }

    const newText = `${indentation}- skill{
${indentation}    s=[
${indentation}    ${selectedLines.join(`\n${indentation}    `)}
${indentation}    ]}\n`;

    editor.edit((editBuilder) => {
        editBuilder.replace(selection, newText);
    });
}
