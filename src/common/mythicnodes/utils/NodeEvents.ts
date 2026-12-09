import * as vscode from 'vscode';
import pLimit from 'p-limit';
import { getNodeFileType } from '@core/fileType';
import type { NodeFile } from '@core/mythicnodes/nodeStore';
import { ConfigProvider } from '@common/providers/configProvider';
import { getLogger } from '@common/providers/loggerProvider';
import { openDocumentTactfully } from '@common/utils/uriutils';
import { withLineFeeds } from '@core/textPlaces';
import { timeCounter } from '@core/utils/timeUtils';
import { fromVsUri } from '@common/utils/vscodeValues';
import { nodeStore } from '@common/providers/nodeStoreProvider';

import { drawMarks } from './NodeDecorations';

let eventsLoaded = false;

const disposables: vscode.Disposable[] = [];

/** Reads the document into the store again, if its Nodes are read. */
function readDocument(document: vscode.TextDocument): void {
    const uri = fromVsUri(document.uri);
    const fileType = getNodeFileType(uri);
    if (fileType) {
        nodeStore.replaceDocument(uri, fileType, document.getText());
    }
}

/** Until the document is read again, takes away the marks that an edit moved. */
function dropMovedMarks(event: vscode.TextDocumentChangeEvent): boolean {
    const uri = fromVsUri(event.document.uri);
    let dropped = false;
    let firstLine: number | undefined;
    for (const change of event.contentChanges) {
        const line = change.range.start.line;
        if (change.text.includes('\n')) {
            firstLine = Math.min(firstLine ?? line, line);
        } else {
            dropped =
                nodeStore.dropMarks(
                    uri,
                    ({ kind, range }) => kind === 'delayTracking' && range.start.line === line
                ) || dropped;
        }
    }
    if (firstLine !== undefined) {
        dropped = nodeStore.dropMarks(uri, ({ range }) => range.end.line >= firstLine) || dropped;
    }
    return dropped;
}

export function loadNodeEvents(context: vscode.ExtensionContext) {
    if (eventsLoaded) {
        return;
    }
    eventsLoaded = true;
    vscode.workspace.onDidSaveTextDocument(
        (document) => {
            if (!document || !document.uri) {
                return;
            }
            if (!ConfigProvider.registry.fileParsingPolicy.get('parseOnSave')) {
                return;
            }
            readDocument(document);
            drawMarks();
        },
        undefined,
        disposables
    );

    vscode.workspace.onDidChangeTextDocument(
        (event) => {
            if (event.contentChanges.length === 0) {
                return;
            }
            const dropped = dropMovedMarks(event);
            if (ConfigProvider.registry.fileParsingPolicy.get('parseOnModification')) {
                readDocument(event.document);
            } else if (!dropped) {
                return;
            }
            drawMarks();
        },
        undefined,
        disposables
    );

    vscode.workspace.onDidRenameFiles(
        async (event) => {
            for (const { oldUri, newUri } of event.files) {
                nodeStore.forgetDocument(fromVsUri(oldUri));
                if (getNodeFileType(fromVsUri(newUri))) {
                    const newDocument = await openDocumentTactfully(newUri);
                    if (newDocument) {
                        readDocument(newDocument);
                    }
                }
            }
            drawMarks();
        },
        undefined,
        disposables
    );

    vscode.workspace.onDidCreateFiles(
        async (event) => {
            for (const file of event.files) {
                if (!getNodeFileType(fromVsUri(file))) {
                    continue;
                }
                const document = await openDocumentTactfully(file);
                if (document) {
                    readDocument(document);
                }
            }
        },
        undefined,
        disposables
    );

    vscode.workspace.onDidDeleteFiles(
        (event) => {
            for (const file of event.files) {
                nodeStore.forgetDocument(fromVsUri(file));
            }
            drawMarks();
        },
        undefined,
        disposables
    );

    vscode.window.onDidChangeVisibleTextEditors(drawMarks, undefined, disposables);

    context.subscriptions.push(...disposables);
}

/** Drops a BOM, as the editor does. */
const decoder = new TextDecoder();

/** A file of Nodes that the scan found, before it is read. */
type UnreadFile = Omit<NodeFile, 'text'> & { file: vscode.Uri };

/** A file of Nodes that the scan found, with its text on the disk. */
type FoundFile = NodeFile & { file: vscode.Uri };

/**
 * The files of Nodes among the files found, with their file type. The others are not read. A file
 * whose file type cannot be told is not read either: why is among the failures.
 */
function nodeFilesOf(files: vscode.Uri[]): { nodeFiles: UnreadFile[]; failures: unknown[] } {
    const nodeFiles: UnreadFile[] = [];
    const failures: unknown[] = [];
    for (const file of files) {
        try {
            const uri = fromVsUri(file);
            const fileType = getNodeFileType(uri);
            if (fileType) {
                nodeFiles.push({ file, uri, fileType });
            }
        } catch (error) {
            failures.push(error);
        }
    }
    return { nodeFiles, failures };
}

/**
 * Reads a file of Nodes. The disk is read even for an open document, which may be closed without
 * saving before the store reads it.
 */
async function readNodeFile({ file, uri, fileType }: UnreadFile): Promise<FoundFile> {
    const text = withLineFeeds(decoder.decode(await vscode.workspace.fs.readFile(file)));
    return { file, uri, fileType, text };
}

/** The documents open now, by their key. */
function openDocumentsNow(): Map<string, vscode.TextDocument> {
    return new Map(
        vscode.workspace.textDocuments.map((document) => [documentKey(document.uri), document])
    );
}

/**
 * The file as the store reads it. The documents are looked up once every file is read, so that a
 * document opened or edited during the scan gives its text as it is now. That text is kept under
 * the document's URI, under which an edit reads the document again.
 */
function textOf(
    { file, ...found }: FoundFile,
    openDocuments: Map<string, vscode.TextDocument>
): NodeFile {
    const document = openDocuments.get(documentKey(file));
    return document && !document.isClosed
        ? { ...found, uri: fromVsUri(document.uri), text: document.getText() }
        : found;
}

/**
 * Whether VS Code takes two `file:` URIs whose paths differ only in case for one document: on
 * Windows and macOS, whose disks ignore case. The web build's `process` says `browser`.
 */
const filePathsIgnoreCase = process.platform === 'win32' || process.platform === 'darwin';

/** The key of a URI among the open documents: equal for the URIs that VS Code takes as one. */
function documentKey(uri: vscode.Uri): string {
    return uri.scheme === 'file' && filePathsIgnoreCase
        ? uri.with({ path: uri.path.toLowerCase() }).toString()
        : uri.toString();
}

/** Reads every file of the workspace into the store, in place of what it had. */
export async function scanAllDocuments(): Promise<void> {
    const time = timeCounter();
    getLogger().debug('Scanning all documents');

    // Find the relevant documents
    const include =
        (ConfigProvider.registry.fileParsingPolicy.get('parsingGlobPattern') as
            string | undefined) || '**/*.{yaml,yml}';

    const exclude = ConfigProvider.registry.fileParsingPolicy.get('excludeGlobPattern') as
        string | undefined;

    getLogger().debug(`Parsing files with include: ${include} and exclude: ${exclude}`);

    time.step();
    const files = await vscode.workspace.findFiles(
        include,
        exclude && exclude !== '' ? exclude : undefined
    );
    // The bench, scripts/bench/scan.ts, parses this line.
    getLogger().log(`Document Find Time: ${time.step()} ms`, vscode.LogLevel.Debug, 'Time Report');

    // Process all files, filtering out those that are not relevant and reading the rest
    const limitAmount = ConfigProvider.registry.fileParsingPolicy.get(
        'parallelParsingLimit'
    ) as number;
    if (limitAmount <= 0) {
        getLogger().warn('File Parsing disabled because parallelParsingLimit is set to <=0');
        nodeStore.forgetAll();
        drawMarks();
        return;
    }
    const limit = pLimit(limitAmount);

    const { nodeFiles, failures } = nodeFilesOf(files);
    // The bench parses this line.
    getLogger().debug(`Found ${files.length} files, ${nodeFiles.length} of them files of Nodes`);
    // The bench parses this line.
    getLogger().log(
        `Document Filter Time: ${time.step()} ms`,
        vscode.LogLevel.Debug,
        'Time Report'
    );

    const results = await Promise.allSettled(
        nodeFiles.map((file) => limit(() => readNodeFile(file)))
    );
    const foundFiles = results
        .filter((result) => result.status === 'fulfilled')
        .map((result) => result.value);
    // The bench parses this line.
    getLogger().debug(`Read ${foundFiles.length} files`);
    const reasons = [
        ...failures,
        ...results
            .filter((result) => result.status === 'rejected')
            .map((rejection) => rejection.reason),
    ];
    if (reasons.length > 0) {
        getLogger().debug(`Failed to read ${reasons.length} files`);
        reasons.forEach((reason, index) => getLogger().debug(`Reason ${index}: ${reason}`));
    }
    // The bench parses this line.
    getLogger().log(`Document Read Time: ${time.step()} ms`, vscode.LogLevel.Debug, 'Time Report');

    const openDocuments = openDocumentsNow();
    nodeStore.replaceAll(foundFiles.map((file) => textOf(file, openDocuments)));
    // The bench parses this line.
    getLogger().log(`Document Scan Time: ${time.step()} ms`, vscode.LogLevel.Debug, 'Time Report');

    // The bench parses this line.
    getLogger().log(
        `Total Time for File Parsing: ${time.stop()}`,
        vscode.LogLevel.Debug,
        'Time Report'
    );
    // The bench parses this line.
    getLogger().debug(`The store holds ${nodeStore.nodeCount()} Nodes`);
    // The bench waits for this line: it ends the scan.
    getLogger().debug('Finished scanning all documents');
    drawMarks();
}
