import * as vscode from 'vscode';
import pLimit from 'p-limit';
import { getFileType } from '@common/fileType';
import { ConfigProvider } from '@common/providers/configProvider';
import { getLogger } from '@common/providers/loggerProvider';
import { openDocumentTactfully } from '@common/utils/uriutils';
import { timeCounter } from '@common/utils/timeUtils';

import { nodeStore } from '../nodeStore';
import type { NodeFileType } from '../readNodes';
import { drawMarks } from './NodeDecorations';

let eventsLoaded = false;

const disposables: vscode.Disposable[] = [];

/** The file type of a document whose Nodes are read, if it has one. */
function nodeFileTypeOf(uri: vscode.Uri): NodeFileType | undefined {
    const fileType = getFileType(uri);
    return fileType?.registry ? { ...fileType, registry: fileType.registry } : undefined;
}

/** Reads the document into the store again, if its Nodes are read. */
function readDocument(document: vscode.TextDocument): void {
    const fileType = nodeFileTypeOf(document.uri);
    if (fileType) {
        nodeStore.replaceDocument(document.uri, fileType, document.getText());
    }
}

/** Until the document is read again, takes away the marks that an edit moved. */
function dropMovedMarks(event: vscode.TextDocumentChangeEvent): boolean {
    let dropped = false;
    let firstLine: number | undefined;
    for (const change of event.contentChanges) {
        const line = change.range.start.line;
        if (change.text.includes('\n')) {
            firstLine = Math.min(firstLine ?? line, line);
        } else {
            dropped =
                nodeStore.dropMarks(
                    event.document.uri,
                    ({ kind, range }) => kind === 'delayTracking' && range.start.line === line
                ) || dropped;
        }
    }
    if (firstLine !== undefined) {
        dropped =
            nodeStore.dropMarks(event.document.uri, ({ range }) => range.end.line >= firstLine) ||
            dropped;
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
                nodeStore.forgetDocument(oldUri);
                if (nodeFileTypeOf(newUri)) {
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
                if (!nodeFileTypeOf(file)) {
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
                nodeStore.forgetDocument(file);
            }
            drawMarks();
        },
        undefined,
        disposables
    );

    vscode.window.onDidChangeVisibleTextEditors(drawMarks, undefined, disposables);

    context.subscriptions.push(...disposables);
}

type OpenedFile = [NodeFileType, vscode.TextDocument] | null;
async function openFile(uri: vscode.Uri): Promise<OpenedFile> {
    const fileType = nodeFileTypeOf(uri);
    if (!fileType) {
        return null;
    }
    return [fileType, await vscode.workspace.openTextDocument(uri)];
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
    getLogger().log(`Document Find Time: ${time.step()} ms`, vscode.LogLevel.Debug, 'Time Report');

    // Process all files, filtering out those that are not relevant and opening up the rest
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

    const results = await Promise.allSettled(files.map((file) => limit(() => openFile(file))));
    getLogger().debug(`Found ${results.length} files`);
    const openedFiles = results
        .filter((result) => result.status === 'fulfilled')
        .map((result) => result.value)
        .filter((result) => result !== null);
    getLogger().debug(`Opened ${openedFiles.length} files`);
    const rejected = results.filter((result) => result.status === 'rejected');
    if (rejected.length > 0) {
        getLogger().debug(`Failed to open ${rejected.length} files`);
        rejected.forEach((rejection, index) =>
            getLogger().debug(`Reason ${index}: ${rejection.reason}`)
        );
    }
    getLogger().log(`Document Open Time: ${time.step()} ms`, vscode.LogLevel.Debug, 'Time Report');

    nodeStore.replaceAll(
        openedFiles.map(([fileType, document]) => ({
            uri: document.uri,
            fileType,
            text: document.getText(),
        }))
    );
    getLogger().log(`Document Scan Time: ${time.step()} ms`, vscode.LogLevel.Debug, 'Time Report');

    getLogger().log(
        `Total Time for File Parsing: ${time.stop()}`,
        vscode.LogLevel.Debug,
        'Time Report'
    );
    getLogger().debug('Finished scanning all documents');
    drawMarks();
}
