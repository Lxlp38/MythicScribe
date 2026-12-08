import type * as vscode from 'vscode';

import { retriggerCompletionsCommand as coreRetrigger } from '../core/completionCommands';

/** The core's command that asks for completions again, for the extension's own completions. */
export const retriggerCompletionsCommand: vscode.Command = coreRetrigger;
