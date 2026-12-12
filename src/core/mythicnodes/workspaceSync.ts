/**
 * Which text of which file the store holds, and when it is read again: the scan of the workspace,
 * the files created, deleted, renamed, saved, edited and closed after it, those that another program
 * changes on disk, and each new set of Datasets. It reads the workspace through a `WorkspacePort`,
 * which the extension makes over VS Code in `src/common/mythicnodes/utils/NodeEvents.ts`.
 */
import pLimit from 'p-limit';
import { getNodeFileType, isMythicFile, type NodeKind, nodeKinds } from '@core/fileType';
import { getLogger } from '@core/log';
import { getSettings } from '@core/settings';
import { withLineFeeds } from '@core/textPlaces';
import { timeCounter } from '@core/utils/timeUtils';

import {
    type BatchWait,
    DiskBatches,
    type DiskChanges,
    type DiskEvent,
    LONG_WAIT,
} from './diskBatches';
import type { HeldFindings } from './heldFindings';
import {
    atOrUnder,
    type NodeFile,
    type NodeStore,
    type TextChange,
    withFolders,
} from './nodeStore';

/** A document open in the editor. */
export interface OpenDocument {
    uri: string;
    /** Its text now, unsaved changes included. */
    text(): string;
}

/** A step of the scan: `find`, `filter` and `read` the files, `store` them, and the `total`. */
export type ScanStep = 'find' | 'filter' | 'read' | 'store' | 'total';

/** What is at a path of the disk. */
export type PathType = 'file' | 'folder';

/** What the sync asks of the workspace. */
export interface WorkspacePort {
    /**
     * The files that match `include` and not `exclude`: in the workspace, or under `folder`. The
     * patterns are relative to the workspace folder, as VS Code's `findFiles` takes them, under
     * `folder` too. A URI that is no folder has none under it.
     */
    findFiles(include: string, exclude: string | undefined, folder?: string): Promise<string[]>;
    /** Whether a URI is under a folder of the workspace, where a search can find its file. */
    isInWorkspace(uri: string): boolean;
    /** The bytes of a file. It rejects for a file that cannot be read. */
    readFile(uri: string): Promise<Uint8Array>;
    /**
     * What is at a URI now: `undefined` when nothing is. It rejects when that cannot be told, as
     * for a locked file or a drive that does not answer.
     */
    typeAt(uri: string): Promise<PathType | undefined>;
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

/** The patterns as one string, equal for the same patterns. */
function patternsKey({ include, exclude }: ReturnType<typeof filePatterns>): string {
    return JSON.stringify([include, exclude]);
}

/**
 * How many files the scan reads at once, from the settings, rounded down, as `p-limit` takes a whole
 * number. Below 1, as when they give none, there is no scan and the disk is not followed.
 */
function parallelParsingLimit(): number {
    return Math.floor(getSettings().parallelParsingLimit() ?? 0);
}

/** How many files are read or looked at once after the scan: one at least, whatever the settings. */
function parallelReads(): number {
    return Math.max(1, parallelParsingLimit());
}

/**
 * Keeps the store in step with the files of the workspace and its open documents. Each event
 * says whether the marks changed, so that the extension draws them again. The store's
 * {@link NodeStore.keyOf} says which URIs name one document.
 */
export class WorkspaceSync {
    /** The kinds of Node whose files the scan read, and the sets of Datasets after it: none before. */
    private kindsRead: Set<NodeKind> | undefined;
    /** Ends with the last work that reads files into the store. */
    private turn: Promise<unknown> = Promise.resolve();
    /** The open documents whose file is gone from the disk, by their key. */
    private readonly goneWhileOpen = new Set<string>();
    /**
     * The paths that could not be looked at, or searched for. The next batch that follows the disk
     * tries again: with no scan, none does.
     */
    private readonly readAgain: string[] = [];
    /**
     * The documents closed that wait for a search, by their key: it tells whether the patterns
     * leave them out.
     */
    private readonly closedToSearch = new Map<string, string>();
    /**
     * The files that the searches found, by their key, and the patterns that they were found with.
     * Patterns take a file for its path alone, so that one found once needs no search again until
     * the settings give others.
     */
    private foundFiles = { patterns: '', keys: new Set<string>() };
    /** The changes on disk, and the documents closed, that wait to be read and looked for together. */
    private readonly batches: DiskBatches;
    /** The paths created while the store is empty that may be folders with the first files of Nodes. */
    private readonly firstFolders: DiskBatches;

    constructor(
        private readonly port: WorkspacePort,
        private readonly store: NodeStore,
        /** The Findings of the store, if they wait for a pause in the edits. */
        private readonly findings?: Pick<HeldFindings, 'hold' | 'release'>,
        /** How long the changes of a batch wait. */
        wait?: BatchWait
    ) {
        this.batches = new DiskBatches(
            (changes) => this.inTurn(() => this.readBatch(changes)),
            wait
        );
        this.firstFolders = new DiskBatches(
            (changes) => this.inTurn(() => this.readFirstFolders(changes)),
            wait ?? LONG_WAIT
        );
    }

    /** Reads no change on disk, and looks for no document closed, from now on. */
    dispose(): void {
        this.batches.dispose();
        this.firstFolders.dispose();
    }

    /**
     * Runs `work`, which reads files into the store, once the work before it is over: two reads of
     * one file never overlap, so the newest text is the one stored last.
     */
    private inTurn<T>(work: () => Promise<T>): Promise<T> {
        const done = this.turn.then(work);
        this.turn = done.catch(() => undefined);
        return done;
    }

    /**
     * Reads every file of the workspace into the store, in place of what it had. From then on, the
     * changes on disk are read too, those heard during the scan included.
     */
    scan(): Promise<boolean> {
        return this.inTurn(() => this.readWorkspace());
    }

    private async readWorkspace(): Promise<boolean> {
        const time = timeCounter();
        const { include, exclude } = filePatterns();
        getLogger().debug(`Parsing files with include: ${include} and exclude: ${exclude}`);

        time.step();
        const files = await this.search();
        this.port.timings?.('find', time.step(), files.length);

        const limitAmount = parallelParsingLimit();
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
     * Reads the files created, if they are files of Nodes that the patterns of the settings take,
     * or are in no workspace folder. A folder created reads the files under it that the scan would
     * read.
     */
    filesCreated(uris: readonly string[]): Promise<boolean> {
        return this.inTurn(() => this.readCreated(uris));
    }

    /** Forgets the files deleted, and every document under a folder deleted. */
    filesDeleted(uris: readonly string[]): boolean {
        const held = this.store.urisUnder(uris);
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
        const read = await this.filesCreated(renames.map(({ newUri }) => newUri));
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
     * Hears of a path that changed on disk, whichever program changed it, VS Code included. It is
     * read with those that change about the same time, and what is there then counts, not `event`:
     * a file deleted and created again is one change. With no scan, it reads nothing. While the
     * store is empty, a path created that is neither a file of Nodes nor a MythicMobs folder waits
     * longer: {@link readFirstFolders}.
     */
    changedOnDisk(event: DiskEvent, uri: string): Promise<boolean> {
        if (!nodeFileTypeNow(uri)) {
            // Such as the log of a server, written all the time. A path that came or went can be a folder.
            if (event === 'changed') {
                return Promise.resolve(false);
            }
            if (event === 'created' && this.store.isEmpty() && !isMythicFolderNow(uri)) {
                return this.firstFolders.add(uri, event);
            }
        }
        return this.batches.add(uri, event);
    }

    /**
     * Reads a document opened with another text than the store holds: its file changed on disk just
     * before, and the batch leaves an open document alone. Its text is asked only if the store
     * holds it.
     */
    documentOpened(uri: string, text: () => string): boolean {
        const held = this.kindsRead && this.store.documentAt(uri);
        return !!held && held.text !== text() && this.readText(uri, text);
    }

    /**
     * Forgets a document closed whose file was deleted on disk while it was open, unless the file
     * is back, or whose file the patterns leave out: the store kept the editor's text until now.
     * With no scan too, a search tells which files the patterns take, unless one found this file
     * already. It waits as the changes on disk do: VS Code also says that a document closes when
     * only its language changes, and opens it again at once.
     */
    documentClosed(uri: string): Promise<boolean> {
        if (this.needsSearch(uri)) {
            this.lookForClosed([uri]);
        } else if (!this.goneWhileOpen.has(this.store.keyOf(uri))) {
            return Promise.resolve(false);
        }
        return this.batches.add(uri, 'changed');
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
            const files = await this.search();
            const inUse = new Set(nodeKinds());
            for (const kind of added) {
                if (inUse.has(kind)) {
                    this.kindsRead?.add(kind);
                }
            }
            await this.inTurn(() => this.readIntoStore(nodeFilesOf(files, added)));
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
     * Brings the store in step with the disk at the paths of a batch: the files there are read
     * again, and the documents of what is gone are forgotten. A document open in the editor that
     * the store holds keeps the editor's text, which its own events bring to the store
     * ({@link readOpenAsSaved} says when a batch does): if its file is gone, it is forgotten once it
     * closes. The documents closed that the patterns leave out are forgotten too: with no scan, a
     * batch does that alone.
     */
    private async readBatch(changes: DiskChanges): Promise<boolean> {
        const openBefore = this.openDocumentsNow();
        const closed = this.drainClosed(openBefore);
        const heard = await this.typesAt(this.pathsToLookAt(changes, openBefore));
        const heldUnderFolders = await this.typesAt(this.store.urisUnder(heard.folder));
        const held = [...this.store.urisUnder(heard.file), ...heldUnderFolders.file];
        const known = new Set(held);
        const { found, leftOut } = await this.searchFor(
            [
                ...heard.folder,
                // The others are known already, or are no files of Nodes.
                ...heard.file.filter((uri) => !known.has(uri) && nodeFileTypeNow(uri)),
            ],
            closed
        );
        const forgotten = new Set(
            (await this.forgetLeftOut(leftOut)).map((uri) => this.store.keyOf(uri))
        );
        // The files that are there, by their key. Where paths ignore case, a file renamed in case
        // takes the URI that the search gives.
        const filesThere = new Map([...held, ...found].map((uri) => [this.store.keyOf(uri), uri]));
        const heldAndOpen = new Set(
            held.map((uri) => this.store.keyOf(uri)).filter((key) => openBefore.has(key))
        );
        const toRead = [...filesThere].filter(
            ([key]) => !heldAndOpen.has(key) && !forgotten.has(key)
        );
        const read = await this.readIntoStore(nodeFilesOf(toRead.map(([, uri]) => uri)));
        const readOpen = await this.readOpenAsSaved([...heldAndOpen]);
        for (const uri of [...heard.file, ...heard.folder, ...heard.gone]) {
            this.goneWhileOpen.delete(this.store.keyOf(uri));
        }
        const forgot = this.forgetGone([...heard.gone, ...heldUnderFolders.gone], filesThere);
        return read || readOpen || forgot || forgotten.size > 0;
    }

    /**
     * Reads the files of Nodes under the paths created while the store was empty, such as a server
     * folder moved in, which the watcher tells as one path. One search finds them, with no look at
     * each path: in a workspace that has nothing to do with MythicMobs, that is all that a build or
     * an install of packages costs. Only the paths that wait to be looked at again are looked at
     * too. If the store has documents by now, it is a batch as any other.
     */
    private async readFirstFolders(changes: DiskChanges): Promise<boolean> {
        if (!this.store.isEmpty()) {
            return this.readBatch(changes);
        }
        if (!this.followsDisk()) {
            return false;
        }
        const again = await this.typesAt(this.takeReadAgain());
        const { found } = await this.searchFor([...changes.keys(), ...again.file, ...again.folder]);
        return this.readIntoStore(nodeFilesOf(found));
    }

    /** The paths that wait to be looked at again. None waits from then on. */
    private takeReadAgain(): string[] {
        return this.readAgain.splice(0);
    }

    /** Whether the changes on disk are read: once a scan ran, and while files are parsed at all. */
    private followsDisk(): boolean {
        return this.kindsRead !== undefined && parallelParsingLimit() >= 1;
    }

    /**
     * The paths of a batch to look at, with those that wait to be looked at again: they mattered
     * when they changed, and whatever became of them since counts. None while the disk is not
     * followed, as with no scan: those that wait then go on waiting.
     */
    private pathsToLookAt(
        changes: DiskChanges,
        openDocuments: ReadonlyMap<string, OpenDocument>
    ): string[] {
        if (!this.followsDisk()) {
            return [];
        }
        const again = this.takeReadAgain();
        return [...new Set([...this.pathsThatMatter(changes, openDocuments), ...again])];
    }

    /**
     * The paths of a batch where what is there matters: those of the documents that the store holds
     * or the editor has open, at the path or under it, and, unless only deleted, the files of Nodes
     * and the folders created that may hold some. A folder may hold some where the store holds
     * documents, or where the folder is one of MythicMobs: {@link readFirstFolders} reads the others.
     */
    private pathsThatMatter(
        changes: DiskChanges,
        openDocuments: ReadonlyMap<string, OpenDocument>
    ): string[] {
        const uris = [...changes.keys()];
        const keys = new Set(uris.map((uri) => this.store.keyOf(uri)));
        const documents = [
            ...this.store.urisUnder(uris).map((uri) => this.store.keyOf(uri)),
            ...[...openDocuments.keys()].filter((key) => atOrUnder(key, keys)),
        ];
        const known = new Set(documents.flatMap(withFolders));
        const storeIsEmpty = this.store.isEmpty();
        return uris.filter((uri) => {
            const event = changes.get(uri);
            if (event !== 'deleted' && nodeFileTypeNow(uri)) {
                return true;
            }
            if (event === 'created' && (!storeIsEmpty || isMythicFolderNow(uri))) {
                return true;
            }
            return known.has(this.store.keyOf(uri));
        });
    }

    /**
     * Reads the documents open in the editor, of these keys, that have the new text of their file:
     * VS Code took it there when another program wrote it, and with `parseOnModification` off no
     * edit brought it to the store. One with unsaved changes is left alone, and so is every one
     * without `parseOnSave`, as the file can be one that the editor saved.
     */
    private async readOpenAsSaved(keys: readonly string[]): Promise<boolean> {
        if (!getSettings().parseOnSave()) {
            return false;
        }
        let read = false;
        for (const key of keys) {
            const document = this.openDocumentsNow().get(key);
            if (!document || this.store.documentAt(document.uri)?.text === document.text()) {
                continue;
            }
            const saved = await this.readBytes(document.uri).catch(() => undefined);
            if (this.openDocumentsNow().get(key)?.text() === saved) {
                read = this.documentOpened(document.uri, () => saved!) || read;
            }
        }
        return read;
    }

    /**
     * The files of the patterns that the workspace has, or those under a `folder`. They are noted,
     * so that {@link mayBeLeftOut} can tell of them later.
     */
    private async search(folder?: string): Promise<string[]> {
        const { include, exclude } = filePatterns();
        const found = await this.port.findFiles(include, exclude, folder);
        const patterns = patternsKey({ include, exclude });
        if (this.foundFiles.patterns !== patterns) {
            this.foundFiles = { patterns, keys: new Set() };
        }
        for (const uri of found) {
            this.foundFiles.keys.add(this.store.keyOf(uri));
        }
        return found;
    }

    /**
     * Whether the patterns of the settings may leave out a file: it is in the workspace, and no
     * search with these patterns found it. They are not asked about one in no workspace
     * folder, as a search of the workspace never finds it. Only a folder there, created or moved in
     * VS Code, has its files searched for, from itself.
     */
    private mayBeLeftOut(uri: string): boolean {
        const found =
            this.searchedWithPatterns() && this.foundFiles.keys.has(this.store.keyOf(uri));
        return !found && this.port.isInWorkspace(uri);
    }

    /** Whether the files found so far were found with the patterns that the settings give now. */
    private searchedWithPatterns(): boolean {
        return this.foundFiles.patterns === patternsKey(filePatterns());
    }

    /**
     * The files of the patterns at the `uris` and under them, and the documents among the `closed`
     * that the patterns leave out. One search of the workspace tells both, and none runs when there
     * is nothing to find. When it fails, the `closed` wait for the next batch, and the `uris` for the
     * next one that follows the disk.
     */
    private async searchFor(
        uris: readonly string[],
        closed: readonly string[] = []
    ): Promise<{ found: string[]; leftOut: string[] }> {
        if (uris.length === 0 && closed.length === 0) {
            return { found: [], leftOut: [] };
        }
        try {
            const keys = new Set(uris.map((uri) => this.store.keyOf(uri)));
            const files = new Map((await this.search()).map((uri) => [this.store.keyOf(uri), uri]));
            return {
                found: [...files].filter(([key]) => atOrUnder(key, keys)).map(([, uri]) => uri),
                leftOut: closed.filter((uri) => !files.has(this.store.keyOf(uri))),
            };
        } catch (error) {
            this.readAgain.push(...uris);
            this.lookForClosed(closed);
            logFailures([error]);
            return { found: [], leftOut: [] };
        }
    }

    /** Has the next batch search for documents closed. */
    private lookForClosed(uris: readonly string[]): void {
        for (const uri of uris) {
            this.closedToSearch.set(this.store.keyOf(uri), uri);
        }
    }

    /**
     * The documents closed that wait for a search, and that still need one: those held, not open
     * again, that no search found meanwhile. None waits from then on.
     */
    private drainClosed(openDocuments: ReadonlyMap<string, OpenDocument>): string[] {
        const closed = [...this.closedToSearch]
            .filter(([key, uri]) => !openDocuments.has(key) && this.needsSearch(uri))
            .map(([, uri]) => uri);
        this.closedToSearch.clear();
        return closed;
    }

    /** Whether the store holds a document that the patterns may leave out. */
    private needsSearch(uri: string): boolean {
        return this.store.holds(uri) && this.mayBeLeftOut(uri);
    }

    /**
     * Forgets the documents that a search did not find, and gives them. One that is open again, or
     * whose workspace folder is gone, is kept. So is one whose path cannot be looked at, as the
     * search may have missed it for that, and every one when the patterns changed since the search:
     * the next batch searches for those again.
     */
    private async forgetLeftOut(uris: readonly string[]): Promise<string[]> {
        const { file, folder, gone } = await this.typesAt(uris);
        const told = new Set(this.searchedWithPatterns() ? [...file, ...folder, ...gone] : []);
        this.lookForClosed(uris.filter((uri) => !told.has(uri)));
        const open = this.openDocumentsNow();
        const leftOut = [...told].filter(
            (uri) => !open.has(this.store.keyOf(uri)) && this.needsSearch(uri)
        );
        this.filesDeleted(leftOut);
        return leftOut;
    }

    /**
     * Forgets the closed documents at the paths that are gone, and under them, and notes the open
     * ones. A document whose key is in `filesThere` is not gone.
     */
    private forgetGone(uris: readonly string[], filesThere: ReadonlyMap<string, string>): boolean {
        const gone = new Set(uris.map((uri) => this.store.keyOf(uri)));
        const open = this.openDocumentsNow();
        for (const key of open.keys()) {
            if (atOrUnder(key, gone) && !filesThere.has(key)) {
                this.goneWhileOpen.add(key);
            }
        }
        return this.filesDeleted(
            this.store.urisUnder(uris).filter((uri) => {
                const key = this.store.keyOf(uri);
                return !open.has(key) && !filesThere.has(key);
            })
        );
    }

    /**
     * The URIs by what is there on disk now. Those where that cannot be told are in none of the
     * lists, so that the store keeps what it has of them, and the next batch that follows the disk
     * looks again.
     */
    private async typesAt(uris: readonly string[]): Promise<Record<PathType | 'gone', string[]>> {
        const limit = pLimit(parallelReads());
        const types = await Promise.allSettled(
            uris.map((uri) => limit(() => this.port.typeAt(uri)))
        );
        const withType = (type?: PathType) =>
            uris.filter((_, index) => {
                const told = types[index];
                return told.status === 'fulfilled' && told.value === type;
            });
        this.readAgain.push(...uris.filter((_, index) => types[index].status === 'rejected'));
        logFailures(rejectionsOf(types));
        return { file: withType('file'), folder: withType('folder'), gone: withType() };
    }

    /**
     * Reads into the store the files of Nodes that were created, and those under the folders
     * created: the open document's text, else the file's bytes. Those that the patterns leave out
     * are not read. A folder whose search fails is left out, and why goes to the log with the
     * files that could not be read.
     */
    private async readCreated(uris: readonly string[]): Promise<boolean> {
        const searches = await Promise.allSettled(uris.map((uri) => this.search(uri)));
        const under = nodeFilesOf(
            searches.flatMap((search) => (search.status === 'fulfilled' ? search.value : []))
        );
        // Those with nothing under them: the files, and the folders with no file of the patterns.
        const alone = nodeFilesOf(
            uris.filter((_, index) => {
                const search = searches[index];
                return search.status === 'fulfilled' && search.value.length === 0;
            })
        );
        const toSearch = alone.nodeFiles.filter((uri) => this.mayBeLeftOut(uri));
        const sure = alone.nodeFiles.filter((uri) => !toSearch.includes(uri));
        const { found } = await this.searchFor(toSearch);
        return this.readIntoStore({
            nodeFiles: [...under.nodeFiles, ...sure, ...found],
            failures: [...rejectionsOf(searches), ...under.failures, ...alone.failures],
        });
    }

    /**
     * Reads the files of Nodes into the store, each in place of what it had, and logs why some
     * could not be read, with the `failures` of finding them. It says whether any has another text
     * than the store had: one with the same text is left as it is.
     */
    private async readIntoStore({ nodeFiles, failures }: NodeFilesFound): Promise<boolean> {
        const { documents } = await this.readFiles(nodeFiles, failures, parallelReads());
        const changed = documents.filter(({ uri, text }) => {
            const held = this.store.documentAt(uri);
            return held?.uri !== uri || held.text !== text;
        });
        for (const { uri, fileType, text } of changed) {
            this.store.replaceDocument(uri, fileType, text);
        }
        return changed.length > 0;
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

/**
 * Whether a folder is one of MythicMobs, or under one, by its path. One that cannot be told now
 * counts as none. The pattern of the MythicMobs folder wants what is after it, hence the slash.
 */
function isMythicFolderNow(uri: string): boolean {
    try {
        return isMythicFile(`${uri}/`);
    } catch {
        return false;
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
