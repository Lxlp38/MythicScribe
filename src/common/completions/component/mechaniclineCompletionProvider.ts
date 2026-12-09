import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { retriggerCompletionsCommand } from '@common/constants';
import {
    doubledSemicolonAt,
    mechanicLineCompletionsAt,
    mechanicLineTriggerCharacters,
} from '@core/mechanicLineCompletions';
import {
    editorIndent,
    fileTypeOf,
    toVsCompletionItem,
    toVsRange,
} from '@common/utils/vscodeValues';

/**
 * What can be written on a Mechanic line, as the core gives it. A second `;` in the braces of an
 * object goes first, and the editor asks again. Until one provider answers for every family, it
 * asks only the Mechanic-line family, so that no item shows twice.
 */
export function mechanicLineCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                const text = document.getText();
                const offset = document.offsetAt(position);
                const fileType = fileTypeOf(document);
                const trigger = context.triggerCharacter;
                const doubled = doubledSemicolonAt(text, offset, fileType, trigger);
                if (doubled) {
                    const edit = new vscode.WorkspaceEdit();
                    edit.delete(document.uri, toVsRange(doubled));
                    await vscode.workspace.applyEdit(edit);
                    vscode.commands.executeCommand(retriggerCompletionsCommand.command);
                    return undefined;
                }
                return mechanicLineCompletionsAt(text, offset, fileType, trigger, {
                    indent: editorIndent(),
                })?.map(toVsCompletionItem);
            },
        },
        ...mechanicLineTriggerCharacters
    );
}
