import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { ScribeMechanicHandler } from '@common/datasets/ScribeMechanic';
import { toVsCompletionItem } from '@common/utils/vscodeValues';
import type { LineObjectType } from '@common/datasets/types/Schema';
import { readMechanicLine } from '@common/mechanicLine';
import {
    checkShouldKeyComplete,
    getListCompletionNeededSpaces,
    keysOfLinesIn,
} from '@common/schemas/resolution/helpers';

/** The objects of a line below a key whose lines are of the Object type. */
export function mechanicCompletionProvider(lines: LineObjectType) {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                if (!checkShouldKeyComplete(document, position, keysOfLinesIn(document, lines))) {
                    return undefined;
                }

                const space = getListCompletionNeededSpaces(document, position, context);
                if (space === undefined) {
                    return undefined;
                }
                if (space !== '') {
                    const editor = vscode.window.activeTextEditor;
                    if (editor === undefined) {
                        return [];
                    }
                    editor.insertSnippet(new vscode.SnippetString(space));
                    vscode.commands.executeCommand('editor.action.triggerSuggest');
                }

                // In a list in a value, such as `conditions=[ - `, the list says what goes.
                const line = readMechanicLine(
                    document.getText(),
                    document.offsetAt(position),
                    () => lines
                );
                const type = (line?.on === 'object' && line.object?.type) || lines;
                return ScribeMechanicHandler.registry[type].mechanicCompletions.map(
                    toVsCompletionItem
                );
            },
        },
        '-',
        ' '
    );
}
