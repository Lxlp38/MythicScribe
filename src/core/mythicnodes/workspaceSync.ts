/**
 * Which text of which file the store holds, and when it is read again: the scan of the workspace,
 * the files created, deleted, renamed, saved and edited after it, and each new set of Datasets. It
 * reads the workspace through a `WorkspacePort`, which the extension makes over VS Code in
 * `src/common/mythicnodes/utils/NodeEvents.ts`.
 */
import pLimit from 'p-limit';
import { getNodeFileType, type NodeKind, nodeKinds } from '@core/fileType';
import { getLogger } from '@core/log';
import { getSettings } from '@core/settings';
import { withLineFeeds } from '@core/textPlaces';
import { timeCounter } from '@core/utils/timeUtils';

import type { HeldFindings } from './heldFindings';
import type { NodeFile, NodeStore, TextChange } from './nodeStore';

/** A document open in the editor. */
export interface OpenDocument {
    uri: string;
    /** Its text now, unsaved changes included. */
    text(): string;
}

/** A step of the scan: `find`, `filter` and `read` the files, `store` them, and the `total`. */
export type ScanStep = 'find' | 'filter' | 'read' | 'store' | 'total';

/** What the sync asks of the workspace. */
export interface WorkspacePort {
    /**
     * The files that match `include` and not `exclude`: in the workspace, or under `folder`. The
     * patterns are relative to the workspace folder, as VS Code's `findFiles` takes them, under
     * `folder` too. A URI that is no folder has none under it.
     */
    findFiles(include: string, exclude: string | undefined, folder?: string): Promise<string[]>;
    /** The bytes of a file. It rejects for a file that cannot be read. */
    readFile(uri: string): Promise<Uint8Array>;
    /** The documents open in the editor now. */
    openDocuments(): OpenDocument[];
    /**
     * Each step of a scan, with how long it took and a count: the files found, the files of
     * Nodes, the files read, the files stored, and, for the total, the Nodes of the store.
     */
    timings?(step: ScanStep, ms: number, count: number): void;
}

/** The decoders of a file, by its BOM. Each drops the BOM, as the editor does. */
const utf8 = new TextDecoder();
const utf16le = new TextDecoder('utf-16le');
const utf16be = new TextDecoder('utf-16be');

/**
 * The text of a file's bytes, as the editor reads it: UTF-16 with a UTF-16 BOM, else UTF-8, and
 * a lone carriage return is a line break.
 */
function decode(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        return withLineFeeds(utf16le.decode(bytes));
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        return withLineFeeds(utf16be.decode(bytes));
    }
    return withLineFeeds(utf8.decode(bytes));
}

/** A rename of a file or a folder. */
export interface Rename {
    oldUri: string;
    newUri: string;
}

/** The patterns of the files that the scan reads and leaves out, from the settings. */
function filePatterns(): { include: string; exclude: string | undefined } {
    const settings = getSettings();
    return {
        include: settings.parsingGlobPattern() || '**/*.{yaml,yml}',
        exclude: settings.excludeGlobPattern() || undefined,
    };
}

/**
 * How many files are read at once, from the settings, rounded down, as `p-limit` takes a whole
 * number: `unset` when they give none.
 */
function parallelParsingLimit(unset: number): number {
    return Math.floor(getSettings().parallelParsingLimit() ?? unset);
}

/**
 * Keeps the store in step with the files of the workspace and its open documents. Each event
 * says whether the marks changed, so that the extension draws them again. The store's
 * {@link NodeStore.keyOf} says which URIs name one document.
 */
export class WorkspaceSync {
    /** The kinds of Node whose files the scan read, and the sets of Datasets after it: none before. */
    private kindsRead: Set<NodeKind> | undefined;

    constructor(
        private readonly port: WorkspacePort,
        private readonly store: NodeStore,
        /** The Findings of the store, if they wait for a pause in the edits. */
        private readonly findings?: Pick<HeldFindings, 'hold' | 'release'>
    ) {}

    /** Reads every file of the workspace into the store, in place of what it had. */
    async scan(): Promise<boolean> {
        const time = timeCounter();
        const { include, exclude } = filePatterns();
        getLogger().debug(`Parsing files with include: ${include} and exclude: ${exclude}`);

        time.step();
        const files = await this.port.findFiles(include, exclude);
        this.port.timings?.('find', time.step(), files.length);

        const limitAmount = parallelParsingLimit(0);
        if (limitAmount <= 0) {
            getLogger().warn('File Parsing disabled because parallelParsingLimit is below 1');
            this.store.forgetAll();
            this.kindsRead = undefined;
            return true;
        }

        this.kindsRead = new Set(nodeKinds());
        const { nodeFiles, failures } = nodeFilesOf(files);
        this.port.timings?.('filter', time.step(), nodeFiles.length);

        const { documents, read } = await this.readFiles(nodeFiles, failures, limitAmount);
        this.port.timings?.('read', time.step(), read);

        this.store.replaceAll(documents);
        this.port.timings?.('store', time.step(), documents.length);
        this.port.timings?.('total', time.delta(), this.store.nodeCount());
        return true;
    }

    /**
     * Reads the files created, if they are files of Nodes. A folder created reads the files under
     * it that the scan would read.
     */
    filesCreated(uris: readonly string[]): Promise<boolean> {
        return this.readCreated(uris);
    }

    /** Forgets the files deleted, and every document under a folder deleted. */
    filesDeleted(uris: readonly string[]): boolean {
        const held = uris.flatMap((uri) => this.store.urisUnder(uri));
        for (const uri of held) {
            this.store.forgetDocument(uri);
        }
        return held.length > 0;
    }

    /**
     * Forgets each file at its old path, and reads it at its new one. A folder renamed forgets
     * every document under its old path, and reads the files under its new one as if created.
     */
    async filesRenamed(renames: readonly Rename[]): Promise<boolean> {
        const forgot = this.filesDeleted(renames.map(({ oldUri }) => oldUri));
        const read = await this.readCreated(renames.map(({ newUri }) => newUri));
        return forgot || read;
    }

    /**
     * Reads a document again once saved, if the settings say so. Its text is asked only then. The
     * Findings that waited for a pause in the edits show now.
     */
    documentSaved(uri: string, text: () => string): boolean {
        const read = !!getSettings().parseOnSave() && this.readText(uri, text);
        this.findings?.release();
        return read;
    }

    /**
     * Reads a document again once edited, its Findings held until the edits pause. If the settings
     * turn that off, only drops the marks that the edit made wrong, and does not ask the text.
     */
    documentChanged(uri: string, text: () => string, changes: readonly TextChange[]): boolean {
        if (changes.length === 0) {
            return false;
        }
        if (!getSettings().parseOnModification()) {
            return this.store.edited(uri, changes);
        }
        if (getNodeFileType(uri)) {
            this.findings?.hold();
        }
        return this.readText(uri, text);
    }

    /**
     * Reads every document of the store again at once, as a new set of Datasets asks: an open
     * document's text, else the text the store keeps. Then, when the set adds a kind of Node since
     * the scan, and since the set before, it reads the files of the new kinds that the scan would
     * read, as the scan reads them: the disk is read for those alone, and only once a scan ran.
     * A new kind counts as read once the search for its files succeeded, so that the next set
     * tries again when it fails, and only if it is still in use then: a kind that a later set
     * took out during the search is searched again by the set that adds it back.
     */
    async datasetsPutInUse(): Promise<boolean> {
        const openDocuments = this.openDocumentsNow();
        this.store.readAllAgain(getNodeFileType, (uri) =>
            openDocuments.get(this.store.keyOf(uri))?.text()
        );
        const added = this.kindsAdded();
        if (added.size > 0) {
            const { include, exclude } = filePatterns();
            const files = await this.port.findFiles(include, exclude);
            const inUse = new Set(nodeKinds());
            for (const kind of added) {
                if (inUse.has(kind)) {
                    this.kindsRead?.add(kind);
                }
            }
            await this.readIntoStore(nodeFilesOf(files, added));
        }
        return true;
    }

    /**
     * The kinds of Node of the Datasets in use that the files were not read for: none before the
     * scan. From now on, the files were read for the other kinds in use, and for no kind out of
     * use.
     */
    private kindsAdded(): Set<NodeKind> {
        if (!this.kindsRead) {
            return new Set();
        }
        const kinds = nodeKinds();
        const added = new Set(kinds.filter((kind) => !this.kindsRead!.has(kind)));
        this.kindsRead = new Set(kinds.filter((kind) => !added.has(kind)));
        return added;
    }

    /**
     * Reads a document's text into the store, if it is a file of Nodes. If it is one whose file
     * type is out of use, the store keeps the text for when it returns: no marks change.
     */
    private readText(uri: string, text: () => string): boolean {
        const fileType = getNodeFileType(uri);
        if (!fileType) {
            this.store.keepText(uri, text);
            return false;
        }
        this.store.replaceDocument(uri, fileType, text());
        return true;
    }

    /**
     * Reads into the store the files of Nodes that were created, and those under the folders
     * created: the open document's text, else the file's bytes. A URI whose search fails is left
     * out, and why goes to the log with the files that could not be read.
     */
    private async readCreated(uris: readonly string[]): Promise<boolean> {
        const { include, exclude } = filePatterns();
        const searches = await Promise.allSettled(
            uris.map(async (uri) => {
                const under = await this.port.findFiles(include, exclude, uri);
                return under.length > 0 ? under : [uri];
            })
        );
        const found = searches.flatMap((search) =>
            search.status === 'fulfilled' ? search.value : []
        );
        const { nodeFiles, failures } = nodeFilesOf(found);
        return this.readIntoStore({
            nodeFiles,
            failures: [...rejectionsOf(searches), ...failures],
        });
    }

    /**
     * Reads the files of Nodes into the store, each in place of what it had, and logs why some
     * could not be read, with the `failures` of finding them. It says whether it read any.
     */
    private async readIntoStore({ nodeFiles, failures }: NodeFilesFound): Promise<boolean> {
        const { documents } = await this.readFiles(
            nodeFiles,
            failures,
            Math.max(1, parallelParsingLimit(1))
        );
        for (const { uri, fileType, text } of documents) {
            this.store.replaceDocument(uri, fileType, text);
        }
        return documents.length > 0;
    }

    /**
     * Reads the files of Nodes, at most `limitAmount` at once, and logs why some could not be read,
     * with the `failures` of telling their file types. It gives the text of each, as
     * {@link textOf} takes it, and how many files the disk gave.
     */
    private async readFiles(
        nodeFiles: readonly string[],
        failures: readonly unknown[],
        limitAmount: number
    ): Promise<{ documents: NodeFile[]; read: number }> {
        const limit = pLimit(limitAmount);
        const results = await Promise.allSettled(
            nodeFiles.map((uri) => limit(() => this.readBytes(uri)))
        );
        logFailures([...failures, ...rejectionsOf(results)]);
        const openDocuments = this.openDocumentsNow();
        return {
            documents: nodeFiles.flatMap(
                (uri, index) => this.textOf(uri, results[index], openDocuments) ?? []
            ),
            read: results.filter((result) => result.status === 'fulfilled').length,
        };
    }

    private async readBytes(uri: string): Promise<string> {
        return decode(await this.port.readFile(uri));
    }

    /** The documents open now, by their key. */
    private openDocumentsNow(): Map<string, OpenDocument> {
        return new Map(
            this.port.openDocuments().map((document) => [this.store.keyOf(document.uri), document])
        );
    }

    /**
     * The file as the store reads it, or `undefined` for a file closed in the editor that could
     * not be read, or that is no file of Nodes any more. The documents and the file type are
     * looked up once every file is read, so that a document opened or edited during the scan
     * gives its text as it is now, even when its disk could not be read, and a new set of Datasets
     * put in use meanwhile gives the file type. That text is kept under the document's URI, under
     * which an edit reads the document again.
     */
    private textOf(
        uri: string,
        read: PromiseSettledResult<string>,
        openDocuments: Map<string, OpenDocument>
    ): NodeFile | undefined {
        const fileType = nodeFileTypeNow(uri);
        if (!fileType) {
            return undefined;
        }
        const document = openDocuments.get(this.store.keyOf(uri));
        if (document) {
            return { uri: document.uri, fileType, text: document.text() };
        }
        return read.status === 'fulfilled' ? { uri, fileType, text: read.value } : undefined;
    }
}

/** The files of Nodes that a search found, and why some files could not be told. */
interface NodeFilesFound {
    nodeFiles: readonly string[];
    failures: readonly unknown[];
}

/**
 * The files of Nodes among the files found: those with a file type of Nodes, of these `kinds`
 * alone when it is given. The others are not read. A file whose file type cannot be told is not
 * read either: why is among the failures.
 */
function nodeFilesOf(files: readonly string[], kinds?: ReadonlySet<NodeKind>): NodeFilesFound {
    const nodeFiles: string[] = [];
    const failures: unknown[] = [];
    for (const uri of files) {
        try {
            const fileType = getNodeFileType(uri);
            if (fileType && (!kinds || kinds.has(fileType.kind))) {
                nodeFiles.push(uri);
            }
        } catch (error) {
            failures.push(error);
        }
    }
    return { nodeFiles, failures };
}

/**
 * The file type of a file of Nodes once its text is read, or `undefined` if it has none now. One
 * that cannot be told now counts as none.
 */
function nodeFileTypeNow(uri: string): NodeFile['fileType'] | undefined {
    try {
        return getNodeFileType(uri);
    } catch {
        return undefined;
    }
}

/** Why each of the promises that were rejected was. */
function rejectionsOf(results: readonly PromiseSettledResult<unknown>[]): unknown[] {
    return results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
}

/** Logs why files could not be read. */
function logFailures(reasons: readonly unknown[]): void {
    if (reasons.length === 0) {
        return;
    }
    getLogger().debug(`Failed to read ${reasons.length} files`);
    reasons.forEach((reason, index) => getLogger().debug(`Reason ${index}: ${String(reason)}`));
}
