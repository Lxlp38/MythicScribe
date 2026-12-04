import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { ScribeMechanicHandler } from '@common/datasets/ScribeMechanic';
import type { LineObjectType } from '@common/datasets/types/Schema';
import { readMechanicLine } from '@common/mechanicLine';
import {
    checkShouldKeyComplete,
    getListCompletionNeededSpaces,
} from '@common/schemas/resolution/helpers';

export function mechanicCompletionProvider(
    lines: LineObjectType,
    /** The keys whose lines are of the registry, in a document. */
    keysOf: (document: vscode.TextDocument) => string[] | undefined
) {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                const keys = keysOf(document);
                if (!keys || !checkShouldKeyComplete(document, position, keys)) {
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
                return ScribeMechanicHandler.registry[type].mechanicCompletions;
            },
        },
        '-',
        ' '
    );
}
