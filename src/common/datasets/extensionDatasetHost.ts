/**
 * The Dataset host of the extension: the core reads and keeps the Datasets through VS Code's
 * `workspace.fs`, which the web build must use too, and its `globalState`.
 */
import * as vscode from 'vscode';

import { type CoreFileSystem, type DatasetHost } from '../../core/datasets/datasetHost';

function isFileNotFound(error: unknown): boolean {
    return error instanceof vscode.FileSystemError && error.code === 'FileNotFound';
}

/** Rethrows the error, unless it says that the file is not there. */
function unlessFileNotFound(error: unknown): undefined {
    if (!isFileNotFound(error)) {
        throw error;
    }
    return undefined;
}

/** `workspace.fs`, which can return a Thenable, as a promise that is undefined when the file is not there. */
function orNotThere<T>(result: Thenable<T>): Promise<T | undefined> {
    return Promise.resolve(result).catch(unlessFileNotFound);
}

const uri = (text: string) => vscode.Uri.parse(text);

/** The files of VS Code, local, remote or in the browser. */
export const extensionFiles: CoreFileSystem = {
    async readFile(file) {
        const content = await orNotThere(vscode.workspace.fs.readFile(uri(file)));
        return content && new TextDecoder().decode(content);
    },
    writeFile: (file, text) =>
        Promise.resolve(vscode.workspace.fs.writeFile(uri(file), new TextEncoder().encode(text))),
    createDirectory: (folder) => Promise.resolve(vscode.workspace.fs.createDirectory(uri(folder))),
    rename: (from, to) =>
        Promise.resolve(vscode.workspace.fs.rename(uri(from), uri(to), { overwrite: true })),
    async delete(file) {
        await orNotThere(vscode.workspace.fs.delete(uri(file), { recursive: true }));
    },
    async readDirectory(folder) {
        const entries = (await orNotThere(vscode.workspace.fs.readDirectory(uri(folder)))) ?? [];
        return entries.map(([name]) => name);
    },
    async modified(file) {
        return (await orNotThere(vscode.workspace.fs.stat(uri(file))))?.mtime;
    },
};

/** The Dataset host of this activation of the extension. */
export function datasetHostOf(context: vscode.ExtensionContext): DatasetHost {
    return {
        bundledFolder: context.extensionUri.toString(),
        storageFolder: context.globalStorageUri.toString(),
        kept: context.globalState,
        testMode: context.extensionMode === vscode.ExtensionMode.Test,
        // The build says it: esbuild writes 'web' here in the web build.
        runtime: process.env.RUNTIME_ENV === 'web' ? 'web' : 'desktop',
        files: extensionFiles,
        // The global fetch of the moment of each call, not of this one.
        fetch: (input, init) => fetch(input, init),
    };
}
