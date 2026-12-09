import * as vscode from 'vscode';
import { isMythicFile } from '@core/fileType';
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

    registerCodeActionsProvider(
        provider: vscode.CodeActionProvider,
        metadata: vscode.CodeActionProviderMetadata
    ): vscode.Disposable {
        return vscode.languages.registerCodeActionsProvider(
            SELECTOR,
            {
                provideCodeActions: (document, range, context, token) =>
                    isMythicFile(fromVsUri(document.uri))
                        ? provider.provideCodeActions(document, range, context, token)
                        : undefined,
            },
            metadata
        );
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
