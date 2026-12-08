import type { Command } from 'vscode-languageserver-types';

/** Asks the editor for completions again: a completion runs it when more is written after it. */
export const retriggerCompletionsCommand: Command = {
    command: 'editor.action.triggerSuggest',
    title: 'Re-trigger completions...',
};
