/**
 * The VS Code adapter of the sync of the store with the workspace
 * (`src/core/mythicnodes/workspaceSync.ts`): it wires VS Code's events to the sync, reads the
 * workspace for it, logs the steps of its scan, and draws the marks again when they changed, or when
 * the setting that turns them on does. Each new set of Datasets has the sync read the store again,
 * and the files of a kind of Node it adds.
 */
import * as vscode from 'vscode';
import { onDidPutInUse } from '@core/datasets/datasetLoader';
import { logRejection } from '@core/log';
import { type ScanStep, type WorkspacePort, WorkspaceSync } from '@core/mythicnodes/workspaceSync';
import { getLogger } from '@common/providers/loggerProvider';
import { fromVsRange, fromVsUri, toVsUri } from '@common/utils/vscodeValues';
import { ConfigProvider } from '@common/providers/configProvider';
import { heldFindings, nodeStore } from '@common/providers/nodeStoreProvider';

import { drawMarks } from './NodeDecorations';

/** The files that the scan running now found, for the line that counts its files of Nodes. */
let filesFound = 0;

/** Writes a step of the scan to the log. The bench, `scripts/bench/scan.ts`, parses each line. */
function logStep(step: ScanStep, ms: number, count: number): void {
    const timeReport = (message: string) =>
        getLogger().log(message, vscode.LogLevel.Debug, 'Time Report');
    switch (step) {
        case 'find':
            filesFound = count;
            // The bench parses this line.
            timeReport(`Document Find Time: ${ms} ms`);
            return;
        case 'filter':
            // The bench parses this line.
            getLogger().debug(`Found ${filesFound} files, ${count} of them files of Nodes`);
            // The bench parses this line.
            timeReport(`Document Filter Time: ${ms} ms`);
            return;
        case 'read':
            // The bench parses this line.
            getLogger().debug(`Read ${count} files`);
            // The bench parses this line.
            timeReport(`Document Read Time: ${ms} ms`);
            return;
        case 'store':
            // The bench parses this line.
            timeReport(`Document Scan Time: ${ms} ms`);
            return;
        case 'total':
            // The bench parses this line.
            timeReport(`Total Time for File Parsing: ${ms} ms`);
            // The bench parses this line.
            getLogger().debug(`The store holds ${count} Nodes`);
            // The bench waits for this line: it ends the scan.
            getLogger().debug('Finished scanning all documents');
            return;
    }
}

/** Whether a URI names a folder. */
async function isFolder(uri: vscode.Uri): Promise<boolean> {
    try {
        return ((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.Directory) !== 0;
    } catch {
        return false;
    }
}

/** The workspace of VS Code, as the sync reads it. */
const workspacePort: WorkspacePort = {
    async findFiles(include, exclude, folder) {
        if (folder === undefined) {
            return (await vscode.workspace.findFiles(include, exclude)).map(fromVsUri);
        }
        const base = toVsUri(folder);
        if (!(await isFolder(base))) {
            return [];
        }
        // The patterns are relative to the workspace folder, as in the scan: the search starts
        // there, and keeps the files under the folder.
        const searched = vscode.workspace.getWorkspaceFolder(base) ?? base;
        const pattern = new vscode.RelativePattern(searched, include);
        const under = `${base.toString().replace(/\/$/, '')}/`;
        return (await vscode.workspace.findFiles(pattern, exclude))
            .map(fromVsUri)
            .filter((uri) => uri.startsWith(under));
    },
    readFile: (uri) => Promise.resolve(vscode.workspace.fs.readFile(toVsUri(uri))),
    openDocuments: () =>
        vscode.workspace.textDocuments
            .filter((document) => !document.isClosed)
            .map((document) => ({ uri: fromVsUri(document.uri), text: () => document.getText() })),
    timings: logStep,
};

const sync = new WorkspaceSync(workspacePort, nodeStore, heldFindings);

/** Draws the marks again, if an event changed them. */
function drawIfChanged(changed: boolean): void {
    if (changed) {
        drawMarks();
    }
}

/**
 * Whether a document is a file that can be edited: not the old text of one in a diff (`git:`),
 * whose path is the file's, an output channel, or a document that has no file yet.
 */
function isEditableFile({ uri }: vscode.TextDocument): boolean {
    return vscode.workspace.fs.isWritableFileSystem(uri.scheme) === true;
}

let eventsLoaded = false;

const disposables: vscode.Disposable[] = [];

export function loadNodeEvents(context: vscode.ExtensionContext) {
    if (eventsLoaded) {
        return;
    }
    eventsLoaded = true;
    const stopReadingAgain = onDidPutInUse(() =>
        logRejection(
            sync.datasetsPutInUse().then(drawIfChanged),
            'Error while reading the documents for a new set of Datasets'
        )
    );
    disposables.push({ dispose: stopReadingAgain });
    vscode.workspace.onDidSaveTextDocument(
        (document) => {
            if (!document?.uri) {
                return;
            }
            drawIfChanged(sync.documentSaved(fromVsUri(document.uri), () => document.getText()));
        },
        undefined,
        disposables
    );

    vscode.workspace.onDidChangeTextDocument(
        ({ document, contentChanges }) => {
            if (!isEditableFile(document)) {
                return;
            }
            drawIfChanged(
                sync.documentChanged(
                    fromVsUri(document.uri),
                    () => document.getText(),
                    contentChanges.map(({ range, text }) => ({ range: fromVsRange(range), text }))
                )
            );
        },
        undefined,
        disposables
    );

    vscode.workspace.onDidRenameFiles(
        async (event) =>
            drawIfChanged(
                await sync.filesRenamed(
                    event.files.map(({ oldUri, newUri }) => ({
                        oldUri: fromVsUri(oldUri),
                        newUri: fromVsUri(newUri),
                    }))
                )
            ),
        undefined,
        disposables
    );

    vscode.workspace.onDidCreateFiles(
        async (event) => drawIfChanged(await sync.filesCreated(event.files.map(fromVsUri))),
        undefined,
        disposables
    );

    vscode.workspace.onDidDeleteFiles(
        (event) => drawIfChanged(sync.filesDeleted(event.files.map(fromVsUri))),
        undefined,
        disposables
    );

    vscode.window.onDidChangeVisibleTextEditors(drawMarks, undefined, disposables);
    ConfigProvider.registry.decorationOptions.registerCallback('configChange', drawMarks);

    context.subscriptions.push(...disposables);
}

/** Reads every file of the workspace into the store, in place of what it had. */
export async function scanAllDocuments(): Promise<void> {
    getLogger().debug('Scanning all documents');
    drawIfChanged(await sync.scan());
}
