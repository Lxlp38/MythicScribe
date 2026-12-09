import * as vscode from 'vscode';
import { isMythicFile } from '@core/fileType';
import { ConfigProvider } from '@common/providers/configProvider';
import { genericFileCompletionProvider } from '@common/completions/file/genericFileCompletionProvider';
import { triggerfileCompletionProvider } from '@common/completions/file/triggerfileCompletionProvider';
import { commentTagsCompletionProvider } from '@common/completions/component/commentTagsCompletionProvider';
import { lineCommentCompletionProvider } from '@common/completions/component/lineCommentCompletionProvider';
import { mechanicCompletionProvider } from '@common/completions/component/mechanicsCompletionProvider';
import {
    attributeCompletionProvider,
    attributeValueCompletionProvider,
} from '@common/completions/component/attributeCompletionProvider';
import { conditionCompletionProvider } from '@common/completions/component/conditionsCompletionProvider';
import { inlineConditionCompletionProvider } from '@common/completions/component/inlineconditionCompletionProvider';
import {
    inlineMetaskillCompletionProvider,
    metaskillCompletionProvider,
} from '@common/completions/component/inlinemetaskillCompletionProvider';
import { mechaniclineCompletionProvider } from '@common/completions/component/mechaniclineCompletionProvider';
import { targeterCompletionProvider } from '@common/completions/component/targeterCompletionProvider';
import { placeholderCompletionProvider } from '@common/completions/component/placeholderCompletion';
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
        genericFileCompletionProvider(),
        hoverProvider(),
        conditionCompletionProvider(),
        mechanicCompletionProvider('aigoal'),
        mechanicCompletionProvider('aitarget'),
        mechanicCompletionProvider('consumeeffect'),
        triggerfileCompletionProvider(),
        commentTagsCompletionProvider(),
        lineCommentCompletionProvider(),

        attributeCompletionProvider(),
        attributeValueCompletionProvider(),
        inlineConditionCompletionProvider(),
        inlineMetaskillCompletionProvider(),
        mechaniclineCompletionProvider(),
        mechanicCompletionProvider('mechanic'),
        targeterCompletionProvider(),
        definitionProvider(),
        lineCommentQuickFix(),
        metaskillCompletionProvider(),
        placeholderCompletionProvider(),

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
