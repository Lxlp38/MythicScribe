import * as vscode from 'vscode';
import { completionsAt, completionTriggerCharacters } from '@core/completions';
import { doubledSemicolonAt } from '@core/mechanicLineCompletions';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { retriggerCompletionsCommand } from '@common/constants';
import {
    editorIndent,
    fileTypeOf,
    fromVsUri,
    toVsCompletionItem,
    toVsRange,
} from '@common/utils/vscodeValues';

/**
 * The one completion provider: what can be written at the cursor, as `completionsAt` gives it.
 * A second `;` in the braces of an object goes first, and the editor asks again.
 */
export function completionProvider(): vscode.Disposable {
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
                return completionsAt(text, offset, fileType, trigger, {
                    uri: fromVsUri(document.uri),
                    indent: editorIndent(),
                })?.map(toVsCompletionItem);
            },
        },
        ...completionTriggerCharacters
    );
}
