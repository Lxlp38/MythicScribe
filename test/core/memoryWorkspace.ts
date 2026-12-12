import * as path from 'path';

import { URI } from 'vscode-uri';

import type {
    OpenDocument,
    PathType,
    ScanStep,
    WorkspacePort,
} from '../../src/core/mythicnodes/workspaceSync';

/** Whether `uri` is under `folder`. */
function isUnder(uri: string, folder: string): boolean {
    return uri.startsWith(`${folder.replace(/\/$/, '')}/`);
}

/**
 * A workspace in memory, as the sync sees VS Code's: its files as bytes, its open documents as
 * text. A folder is any URI that a file is under. A test changes it, then tells the sync what
 * VS Code would. Its one workspace folder is `root`: as VS Code's `findFiles`, it finds the files
 * under it, and matches the globs against their paths relative to it.
 */
export class MemoryWorkspace implements WorkspacePort {
    constructor(private root: string | undefined = 'file:///w') {}

    /** The bytes of each file, by URI. */
    private readonly files = new Map<string, Uint8Array>();
    /** The text of each open document, by URI, in the order they were opened. */
    private readonly documents = new Map<string, string>();
    /** The files whose reads fail. */
    private readonly unreadable = new Set<string>();
    /** The paths that cannot be looked at, such as a locked one. */
    private readonly unreachable = new Set<string>();
    /** The folders whose searches fail. */
    private readonly unsearchable = new Set<string>();
    /** Whether the next search of the whole workspace fails. */
    private nextSearchFails = false;
    /** What the next search of the whole workspace waits for, before it looks. */
    private nextSearchWaitsFor: Promise<void> | undefined;
    /** What runs while a file is read, before its bytes come. */
    private readonly duringReads = new Map<string, () => void | Promise<void>>();
    /** What runs while a file is read, once its bytes are taken. */
    private readonly afterReads = new Map<string, () => Promise<void>>();
    /** Each step that the sync reported, with its count. */
    readonly steps: [ScanStep, number][] = [];
    /**
     * How many times the sync searched the disk, read a file and asked what a path is: a held
     * search counts twice.
     */
    readonly diskUse = { searches: 0, reads: 0, types: 0 };

    /** Saves a file: its text as UTF-8, or its bytes. */
    save(uri: string, content: string | Uint8Array): void {
        this.files.set(
            uri,
            typeof content === 'string' ? new TextEncoder().encode(content) : content
        );
    }

    /** Opens a document with the text, as if typed and not saved. */
    open(uri: string, text: string): void {
        this.documents.set(uri, text);
    }

    close(uri: string): void {
        this.documents.delete(uri);
    }

    /** Takes the folder out of the workspace: its files stay, and no search finds them. */
    removeWorkspaceFolder(): void {
        this.root = undefined;
    }

    /** Deletes a file, or a folder with every file under it. */
    delete(uri: string): void {
        for (const file of this.files.keys()) {
            if (file === uri || isUnder(file, uri)) {
                this.files.delete(file);
            }
        }
    }

    /** Moves a file, or a folder with every file under it. */
    move(from: string, to: string): void {
        // Taken out first: the files put back would otherwise be met again.
        const moving = [...this.files].filter(([file]) => file === from || isUnder(file, from));
        for (const [file, bytes] of moving) {
            this.files.delete(file);
            this.files.set(to + file.slice(from.length), bytes);
        }
    }

    /** Makes the reads of a file fail. */
    makeUnreadable(uri: string): void {
        this.unreadable.add(uri);
    }

    /** Makes it fail to ask what is at a path, or not any more. */
    makeUnreachable(uri: string, unreachable = true): void {
        if (unreachable) {
            this.unreachable.add(uri);
        } else {
            this.unreachable.delete(uri);
        }
    }

    /** Makes the searches under a folder fail. */
    makeUnsearchable(folder: string): void {
        this.unsearchable.add(folder);
    }

    /** Makes the next search of the whole workspace fail, and the ones after it work. */
    failNextSearch(): void {
        this.nextSearchFails = true;
    }

    /**
     * Holds the next search of the whole workspace, and the ones after it work at once. The
     * search looks when the function returned is called, and finds the files saved by then.
     */
    holdNextSearch(): () => void {
        let release!: () => void;
        this.nextSearchWaitsFor = new Promise((resolve) => {
            release = resolve;
        });
        return release;
    }

    /** Runs `during` while the file is read, before its bytes come. */
    whileReading(uri: string, during: () => void | Promise<void>): void {
        this.duringReads.set(uri, during);
    }

    /** Runs `after` once the bytes of the file are taken, before the sync has them. */
    afterReading(uri: string, after: () => Promise<void>): void {
        this.afterReads.set(uri, after);
    }

    findFiles(include: string, exclude: string | undefined, folder?: string): Promise<string[]> {
        this.diskUse.searches++;
        if (folder !== undefined && this.unsearchable.has(folder)) {
            return Promise.reject(new Error(`Cannot search ${folder}`));
        }
        if (folder === undefined && this.nextSearchFails) {
            this.nextSearchFails = false;
            return Promise.reject(new Error('Cannot search the workspace'));
        }
        const waitsFor = folder === undefined ? this.nextSearchWaitsFor : undefined;
        if (waitsFor) {
            this.nextSearchWaitsFor = undefined;
            return waitsFor.then(() => this.findFiles(include, exclude));
        }
        const { root } = this;
        if (root === undefined) {
            return Promise.resolve([]);
        }
        const found = [...this.files.keys()].filter((file) => {
            if (!isUnder(file, root) || (folder !== undefined && !isUnder(file, folder))) {
                return false;
            }
            const relative = path.posix.relative(URI.parse(root).path, URI.parse(file).path);
            return (
                path.posix.matchesGlob(relative, include) &&
                !(exclude && path.posix.matchesGlob(relative, exclude))
            );
        });
        return Promise.resolve(found);
    }

    isInWorkspace(uri: string): boolean {
        return this.root !== undefined && isUnder(uri, this.root);
    }

    async typeAt(uri: string): Promise<PathType | undefined> {
        this.diskUse.types++;
        if (this.unreachable.has(uri)) {
            throw new Error(`Cannot look at ${uri}`);
        }
        if (this.files.has(uri)) {
            return 'file';
        }
        return [...this.files.keys()].some((file) => isUnder(file, uri)) ? 'folder' : undefined;
    }

    async readFile(uri: string): Promise<Uint8Array> {
        this.diskUse.reads++;
        await this.duringReads.get(uri)?.();
        const bytes = this.files.get(uri);
        if (!bytes || this.unreadable.has(uri)) {
            throw new Error(`Cannot read ${uri}`);
        }
        await this.afterReads.get(uri)?.();
        return bytes;
    }

    openDocuments(): OpenDocument[] {
        return [...this.documents].map(([uri, text]) => ({ uri, text: () => text }));
    }

    timings(step: ScanStep, _ms: number, count: number): void {
        this.steps.push([step, count]);
    }
}
