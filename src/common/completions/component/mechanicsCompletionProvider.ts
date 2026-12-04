import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import {
    AbstractScribeMechanicRegistry,
    ScribeMechanicHandler,
} from '@common/datasets/ScribeMechanic';
import {
    checkShouldKeyComplete,
    getListCompletionNeededSpaces,
} from '@common/schemas/resolution/helpers';
import { isInsideInlineConditionList, isInsideInlineMechanicList } from '@common/utils/cursorutils';
import { attributeSpecialValues } from '@common/datasets/enumSources';

export function mechanicCompletionProvider(
    registry: AbstractScribeMechanicRegistry,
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

                if (isInsideInlineConditionList(document, position, registry)) {
                    return ScribeMechanicHandler.registry.condition.mechanicCompletions;
                }
                if (
                    isInsideInlineMechanicList(
                        document,
                        position,
                        attributeSpecialValues.auracomponents,
                        ScribeMechanicHandler.registry.mechanic
                    )
                ) {
                    return ScribeMechanicHandler.registry.auracomponent.mechanicCompletions;
                }
                return registry.mechanicCompletions;
            },
        },
        '-',
        ' '
    );
}
