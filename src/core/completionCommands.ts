import {
    type Command,
    type CompletionItem,
    CompletionItemKind,
    InsertTextFormat,
} from 'vscode-languageserver-types';

/** Asks the editor for completions again: a completion runs it when more is written after it. */
export const retriggerCompletionsCommand: Command = {
    command: 'editor.action.triggerSuggest',
    title: 'Re-trigger completions...',
};

/**
 * An item that writes a snippet, of the kind, and asks for completions again once inserted unless
 * `again` is false.
 */
export function snippet(
    label: string,
    insertText: string,
    kind: CompletionItemKind = CompletionItemKind.Function,
    again = true
): CompletionItem {
    return {
        label,
        kind,
        insertText,
        insertTextFormat: InsertTextFormat.Snippet,
        ...(again ? { command: retriggerCompletionsCommand } : {}),
    };
}
