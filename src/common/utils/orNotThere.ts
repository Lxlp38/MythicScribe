/** What `workspace.fs` says of a file that is not there, apart from its other errors. */
import * as vscode from 'vscode';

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
export function orNotThere<T>(result: Thenable<T>): Promise<T | undefined> {
    return Promise.resolve(result).catch(unlessFileNotFound);
}
