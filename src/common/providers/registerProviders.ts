import * as vscode from 'vscode';
import { isMythicFile } from '@core/fileType';
import { ConfigProvider } from '@common/providers/configProvider';
import { completionProvider } from '@common/completions/completionProvider';
import { lineCommentQuickFix } from '@common/providers/lineCommentQuickFix';
import { hoverProvider } from '@common/cursorLocationActions/providers/hoverprovider';
import { definitionProvider } from '@common/cursorLocationActions/providers/definitionProvider';
import { removeBracketsTextListener } from '@common/textchanges/bracketsremover';
import { shortcutsProvider } from '@common/textchanges/shortcuts';
import { fromVsUri } from '@common/utils/vscodeValues';

/**
 * Every provider and listener of the editor, each registered once. Each asks the file type
 * of the document it is given.
 */
export function registerProviders(): vscode.Disposable[] {
    return [
        completionProvider(),
        hoverProvider(),
        definitionProvider(),
        lineCommentQuickFix(),

        shortcutsProvider(),
        removeBracketsTextListener(),
        mythicScriptLanguage(),
    ];
}

/** Switches a YAML file of MythicMobs to MythicScript when it is shown, if the settings say so. */
function mythicScriptLanguage(): vscode.Disposable {
    const check = (editor: vscode.TextEditor | undefined) => {
        if (editor) {
            switchLanguage(editor.document);
        }
    };
    check(vscode.window.activeTextEditor);
    return vscode.window.onDidChangeActiveTextEditor(check);
}

function switchLanguage(document: vscode.TextDocument) {
    if (
        ConfigProvider.registry.generic.get('enableMythicScriptSyntax') &&
        document.languageId === 'yaml' &&
        isMythicFile(fromVsUri(document.uri))
    ) {
        vscode.languages.setTextDocumentLanguage(document, 'mythicscript');
    }
}
