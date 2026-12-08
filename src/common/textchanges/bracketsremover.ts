import * as vscode from 'vscode';
import { retriggerCompletionsCommand } from '@common/constants';
import { isMythicFile } from '@common/fileType';
import { ConfigProvider } from '@common/providers/configProvider';
import { fromVsUri } from '@common/utils/vscodeValues';

let lastexecutiontime = 0;

export function removeBracketsTextListener() {
    return vscode.window.onDidChangeTextEditorSelection((event) => {
        if (event.kind !== vscode.TextEditorSelectionChangeKind.Keyboard) {
            return;
        }

        const editor = event.textEditor;
        if (
            !ConfigProvider.registry.generic.get('enableEmptyBracketsAutomaticRemoval') ||
            !isMythicFile(fromVsUri(editor.document.uri))
        ) {
            return;
        }

        if (!editor.selection.isEmpty) {
            return;
        }

        const now = Date.now();
        if (now - lastexecutiontime < 500) {
            return;
        }
        lastexecutiontime = now;

        const document = editor.document;
        const position = editor.selection.active;

        const rangeBeforeCursor = new vscode.Range(position.translate(0, -2), position);
        const textBeforeCursor = document.getText(rangeBeforeCursor);

        if (textBeforeCursor === '{}') {
            const workspaceEdit = new vscode.WorkspaceEdit();

            workspaceEdit.delete(document.uri, rangeBeforeCursor);
            workspaceEdit.insert(document.uri, position.translate(0, -2), ' ');

            vscode.workspace.applyEdit(workspaceEdit).then((success) => {
                if (success) {
                    vscode.commands.executeCommand(retriggerCompletionsCommand.command);
                }
                return success;
            });
        }
    });
}
