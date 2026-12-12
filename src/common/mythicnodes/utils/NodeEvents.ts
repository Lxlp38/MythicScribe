/**
 * The VS Code adapter of the sync of the store with the workspace
 * (`src/core/mythicnodes/workspaceSync.ts`): it wires VS Code's events to the sync, reads the
 * workspace for it, logs the steps of its scan, and draws the marks again when they changed, or when
 * the setting that turns them on does. Each new set of Datasets has the sync read the store again,
 * and the files of a kind of Node it adds. The disk is watched from the scan on, and never with no
 * scan, as with `parseOnStartup` off.
 */
import * as vscode from 'vscode';
import { onDidPutInUse } from '@core/datasets/datasetLoader';
import { logRejection } from '@core/log';
import type { DiskEvent } from '@core/mythicnodes/diskBatches';
import {
    type PathType,
    type ScanStep,
    type WorkspacePort,
    WorkspaceSync,
} from '@core/mythicnodes/workspaceSync';
import { getLogger } from '@common/providers/loggerProvider';
import { orNotThere } from '@common/utils/orNotThere';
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

/** The types of a folder and of a link to one: VS Code adds `SymbolicLink` to the type of its target. */
const FOLDER_TYPES: ReadonlySet<vscode.FileType> = new Set([
    vscode.FileType.Directory,
    vscode.FileType.Directory + vscode.FileType.SymbolicLink,
]);

/**
 * What is at a URI: `undefined` for nothing. It rejects when VS Code cannot look at it, as for a
 * locked file: that is no deleted one.
 */
async function typeAt(uri: vscode.Uri): Promise<PathType | undefined> {
    const stat = await orNotThere(vscode.workspace.fs.stat(uri));
    return stat && (FOLDER_TYPES.has(stat.type) ? 'folder' : 'file');
}

/** The workspace of VS Code, as the sync reads it. */
const workspacePort: WorkspacePort = {
    async findFiles(include, exclude, folder) {
        if (folder === undefined) {
            return (await vscode.workspace.findFiles(include, exclude)).map(fromVsUri);
        }
        const base = toVsUri(folder);
        if ((await typeAt(base)) !== 'folder') {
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
    isInWorkspace: (uri) => vscode.workspace.getWorkspaceFolder(toVsUri(uri)) !== undefined,
    typeAt: (uri) => typeAt(toVsUri(uri)),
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
    // With no scan too, the sync waits before it looks for a document closed.
    disposables.push({ dispose: stopReadingAgain }, sync);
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

    vscode.workspace.onDidOpenTextDocument(
        (document) =>
            drawIfChanged(sync.documentOpened(fromVsUri(document.uri), () => document.getText())),
        undefined,
        disposables
    );

    vscode.workspace.onDidCloseTextDocument(
        ({ uri }) =>
            logRejection(
                sync.documentClosed(fromVsUri(uri)).then(drawIfChanged),
                'Error while looking for the file of a document closed'
            ),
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
    const { decorationOptions } = ConfigProvider.registry;
    const drawingOnChange = decorationOptions.registerCallback('configChange', drawMarks);
    disposables.push({
        dispose: () => decorationOptions.unregisterCallback('configChange', drawingOnChange),
    });

    // All of them when the extension ends: the scan adds the watcher of the disk after this.
    context.subscriptions.push({
        dispose: () => disposables.splice(0).forEach((disposable) => disposable.dispose()),
    });
}

let diskWatched = false;

/**
 * Watches the files and folders of the workspace for what any program does to them, VS Code
 * included. The patterns of the settings do not narrow the watcher: they are for files, and a folder
 * deleted or moved in can be told as one path, with none of its files.
 */
function watchDisk(): void {
    if (diskWatched) {
        return;
    }
    diskWatched = true;
    const hear = (event: DiskEvent) => (uri: vscode.Uri) =>
        logRejection(
            sync.changedOnDisk(event, fromVsUri(uri)).then(drawIfChanged),
            'Error while reading the files changed on disk'
        );
    const watcher = vscode.workspace.createFileSystemWatcher('**/*');
    watcher.onDidCreate(hear('created'), undefined, disposables);
    watcher.onDidChange(hear('changed'), undefined, disposables);
    watcher.onDidDelete(hear('deleted'), undefined, disposables);
    disposables.push(watcher);
}

/**
 * Reads every file of the workspace into the store, in place of what it had, and watches the disk
 * for what changes from then on.
 */
export async function scanAllDocuments(): Promise<void> {
    // Before the scan: the sync reads what changes while it runs once it ends.
    watchDisk();
    getLogger().debug('Scanning all documents');
    drawIfChanged(await sync.scan());
}
