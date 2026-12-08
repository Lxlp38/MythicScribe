import * as vscode from 'vscode';
import { nodeStore } from '@common/providers/nodeStoreProvider';
import { fromVsUri, toVsRange } from '@common/utils/vscodeValues';

/** The CodeLenses of a document: the marks of the document store that have a command. */
class ScribeCodeLensProvider implements vscode.CodeLensProvider {
    private _onDidChangeCodeLensesEmitter = new vscode.EventEmitter<void>();
    public readonly onDidChangeCodeLenses = this._onDidChangeCodeLensesEmitter.event;

    provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
        return nodeStore
            .shownMarksOf(fromVsUri(document.uri))
            .filter(({ command }) => command)
            .map(({ range, command }) => new vscode.CodeLens(toVsRange(range), command));
    }

    refresh(): void {
        this._onDidChangeCodeLensesEmitter.fire();
    }
}

export const scribeCodeLensProvider = new ScribeCodeLensProvider();
