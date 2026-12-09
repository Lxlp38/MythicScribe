import * as vscode from 'vscode';
import { silenceCheck } from '@core/textPlaces';
import { checkOf } from '@common/providers/diagnosticProvider';
import { mythicLanguages } from '@common/providers/mythicLanguages';

/**
 * The quick fix "Disable <check> for this line" on each entry of the Problems panel that shows a
 * Finding that a line comment can silence: it writes the line comment above the entry of the
 * Finding, or adds the Check to the one there (`silenceCheck`).
 */
export function lineCommentQuickFix(): vscode.Disposable {
    return mythicLanguages.registerCodeActionsProvider(
        {
            provideCodeActions(document, _range, { diagnostics }) {
                const text = document.getText();
                return diagnostics.flatMap((diagnostic) => {
                    const check = checkOf(diagnostic);
                    if (!check) {
                        return [];
                    }
                    const at = document.offsetAt(diagnostic.range.start);
                    const silence = silenceCheck(text, at, check);
                    if (!silence) {
                        return [];
                    }
                    const { offset, text: inserted } = silence;
                    const action = new vscode.CodeAction(
                        `Disable ${check} for this line`,
                        vscode.CodeActionKind.QuickFix
                    );
                    action.diagnostics = [diagnostic];
                    action.edit = new vscode.WorkspaceEdit();
                    action.edit.insert(document.uri, document.positionAt(offset), inserted);
                    return [action];
                });
            },
        },
        { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }
    );
}
