import * as vscode from 'vscode';

export async function openDocumentTactfully(uri: vscode.Uri) {
    try {
        return await vscode.workspace.openTextDocument(uri);
    } catch {
        return undefined;
    }
}
