import * as vscode from 'vscode';

/**
 * Writes a color where the cursor is and opens the color picker. The colour Enums of
 * `src/core/datasets/ScribeEnum.ts` say which color.
 */
export async function insertColor(color: string, position?: vscode.Position) {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }

    if (!position) {
        position = editor.selection.active;
    }

    // Insert the color at the current position
    await editor.edit((editBuilder) => {
        editBuilder.insert(position, color);
    });

    // Move the cursor to the end of the inserted color
    const newPosition = position.translate(0, color.length);
    editor.selection = new vscode.Selection(newPosition, newPosition);

    // Trigger the native color picker
    await vscode.commands.executeCommand('editor.action.showOrFocusStandaloneColorPicker');
}
