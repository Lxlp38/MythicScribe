import * as vscode from 'vscode';
import { nodeStore } from '@common/mythicnodes/nodeStore';
import { ConfigProvider } from '@common/providers/configProvider';

/** The CodeLenses of a document: the marks of the document store that have a command. */
export class ScribeCodeLensProvider implements vscode.CodeLensProvider {
    private _onDidChangeCodeLensesEmitter = new vscode.EventEmitter<void>();
    public readonly onDidChangeCodeLenses = this._onDidChangeCodeLensesEmitter.event;

    provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
        return nodeStore
            .marksOf(document.uri)
            .filter(
                ({ kind, command }) =>
                    command && ConfigProvider.registry.decorationOptions.get(kind)
            )
            .map(({ range, command }) => new vscode.CodeLens(range, command));
    }

    refresh(): void {
        this._onDidChangeCodeLensesEmitter.fire();
    }
}

export const scribeCodeLensProvider = new ScribeCodeLensProvider();
