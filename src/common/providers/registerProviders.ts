import * as vscode from 'vscode';
import { getFileType, isMythicFile } from '@common/fileType';
import { keyAliases } from '@common/objectInfos';
import { ScribeMechanicHandler } from '@common/datasets/ScribeMechanic';
import type { LineObjectType } from '@common/datasets/types/Schema';
import { ConfigProvider } from '@common/providers/configProvider';
import { genericFileCompletionProvider } from '@common/completions/file/genericFileCompletionProvider';
import { triggerfileCompletionProvider } from '@common/completions/file/triggerfileCompletionProvider';
import { commentTagsCompletionProvider } from '@common/completions/component/commentTagsCompletionProvider';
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
import { hoverProvider } from '@common/cursorLocationActions/providers/hoverprovider';
import { definitionProvider } from '@common/cursorLocationActions/providers/definitionProvider';
import { removeBracketsTextListener } from '@common/textchanges/bracketsremover';
import { shortcutsProvider } from '@common/textchanges/shortcuts';

/**
 * Every provider and listener of the editor, each registered once. Each asks the file type
 * of the document it is given.
 */
export function registerProviders(): vscode.Disposable[] {
    const registry = ScribeMechanicHandler.registry;
    return [
        genericFileCompletionProvider(),
        hoverProvider(),
        conditionCompletionProvider(),
        mechanicCompletionProvider(registry.aigoal, lineKeys('aigoal')),
        mechanicCompletionProvider(registry.aitarget, lineKeys('aitarget')),
        mechanicCompletionProvider(registry.consumeeffect, lineKeys('consumeeffect')),
        triggerfileCompletionProvider(),
        commentTagsCompletionProvider(),

        attributeCompletionProvider(),
        attributeValueCompletionProvider(),
        inlineConditionCompletionProvider(),
        inlineMetaskillCompletionProvider(),
        mechaniclineCompletionProvider(),
        mechanicCompletionProvider(registry.mechanic, () => keyAliases.Skills),
        targeterCompletionProvider(),
        definitionProvider(),
        metaskillCompletionProvider(),
        placeholderCompletionProvider(),

        shortcutsProvider(),
        removeBracketsTextListener(),
        mythicScriptLanguage(),
    ];
}

/** The keys of the Schema of a document's file type whose lines are of an Object type. */
function lineKeys(lines: LineObjectType) {
    return (document: vscode.TextDocument): string[] | undefined => {
        const type = getFileType(document.uri);
        return type?.schema ? type.lineKeys(lines) : undefined;
    };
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
        isMythicFile(document.uri)
    ) {
        vscode.languages.setTextDocumentLanguage(document, 'mythicscript');
    }
}
