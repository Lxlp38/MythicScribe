import * as vscode from 'vscode';
import { isMythicFile } from '@common/fileType';
import { fromVsUri } from '@common/utils/vscodeValues';

/** The languages of a MythicMobs file, whether the extension switched it or not. */
const SELECTOR = ['mythicscript', 'yaml'];

/**
 * Like `vscode.languages`, for MythicMobs files only: a provider registers once, and is
 * asked only about a document that is a MythicMobs file.
 */
export const mythicLanguages = {
    registerCompletionItemProvider(
        provider: vscode.CompletionItemProvider,
        ...triggerCharacters: string[]
    ): vscode.Disposable {
        return vscode.languages.registerCompletionItemProvider(
            SELECTOR,
            {
                provideCompletionItems: (document, position, token, context) =>
                    isMythicFile(fromVsUri(document.uri))
                        ? provider.provideCompletionItems(document, position, token, context)
                        : undefined,
                resolveCompletionItem: provider.resolveCompletionItem?.bind(provider),
            },
            ...triggerCharacters
        );
    },

    registerHoverProvider(provider: vscode.HoverProvider): vscode.Disposable {
        return vscode.languages.registerHoverProvider(SELECTOR, {
            provideHover: (document, position, token) =>
                isMythicFile(fromVsUri(document.uri))
                    ? provider.provideHover(document, position, token)
                    : undefined,
        });
    },

    /** For the MythicScript language only. */
    registerDefinitionProvider(provider: vscode.DefinitionProvider): vscode.Disposable {
        return vscode.languages.registerDefinitionProvider('mythicscript', {
            provideDefinition: (document, position, token) =>
                isMythicFile(fromVsUri(document.uri))
                    ? provider.provideDefinition(document, position, token)
                    : undefined,
        });
    },
};
