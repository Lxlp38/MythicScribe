import * as vscode from 'vscode';
import * as sinon from 'sinon';

import { getLineKeys } from '../../src/common/datasets/schemaDatasets';

/** The provider that a function registers through `vscode.languages`, caught instead of registered. */
function caught<P>(
    method: 'registerCompletionItemProvider' | 'registerHoverProvider',
    register: () => vscode.Disposable
): P {
    const stub = sinon.stub(vscode.languages, method).returns({ dispose: () => undefined });
    try {
        register();
        return stub.firstCall.args[1] as P;
    } finally {
        stub.restore();
    }
}

/** The completion provider that a function registers, caught instead of registered. */
export function completionProviderOf(
    register: () => vscode.Disposable
): vscode.CompletionItemProvider {
    return caught('registerCompletionItemProvider', register);
}

/** The hover provider that a function registers, caught instead of registered. */
export function hoverProviderOf(register: () => vscode.Disposable): vscode.HoverProvider {
    return caught('registerHoverProvider', register);
}

/** The keys of mechanic lines in the Schema of mobs: the Datasets are not loaded in a test file. */
export const mobSkillKeys = getLineKeys('mob', 'mechanic');

/** Adds a key to a list of keys for the suite. */
export function withKey(keys: string[], key: string) {
    suiteSetup(() => keys.push(key));
    suiteTeardown(() => keys.splice(keys.lastIndexOf(key), 1));
}

// Each test file has its own copy of this module: the run keeps their documents apart.
const run = Math.random().toString(36).slice(2);
let files = 0;

/** A new document with the text, in the Mobs folder of MythicMobs, or with no file type. Not saved. */
export async function newFile(content: string, folder = 'Mobs/'): Promise<vscode.TextDocument> {
    files++;
    const path = `/srv/MythicMobs/${folder}file-${run}-${files}.yml`;
    const document = await vscode.workspace.openTextDocument(
        vscode.Uri.from({ scheme: 'untitled', path })
    );
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, new vscode.Position(0, 0), content);
    await vscode.workspace.applyEdit(edit);
    return document;
}
