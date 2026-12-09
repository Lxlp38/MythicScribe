import * as vscode from 'vscode';
import * as yamlutils from '@common/utils/yamlutils';

/** Puts the rows of the selection in the list of an inline metaskill, `- skill{s=[ ... ]}`. */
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
