import * as vscode from 'vscode';

import {
    DefaultingPromiseCallbackProvider,
    PromiseCallbackProvider,
} from './providers/callbackProvider';

export const filesToUpdateProvider = new DefaultingPromiseCallbackProvider<
    string,
    'shouldUpdate' | 'isFineAsIs'
>();

export const edcsUriProvider = new PromiseCallbackProvider<'edcsUri', vscode.Uri>();
