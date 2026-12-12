/**
 * When the changes on disk are read, and the documents closed looked for: together, once they pause,
 * as a `git pull` changes hundreds of files and the watcher tells of them in several goes.
 */

/** What happened to a path, as the watcher of the disk says. A document closed counts as `changed`. */
export type DiskEvent = 'created' | 'changed' | 'deleted';

/** The paths of a batch, as URIs, with what happened to each. */
export type DiskChanges = ReadonlyMap<string, DiskEvent>;

/** How long the changes of a batch are waited for, in milliseconds. */
export interface BatchWait {
    /** From the last change. */
    pause: number;
    /** From the first one, however many follow: a program may never stop writing. */
    longest: number;
}

const WAIT: BatchWait = { pause: 300, longest: 2000 };

/**
 * The wait for what is created where no file of Nodes is known: a build or an install of packages,
 * which writes for a while, ends in one batch or a few.
 */
export const LONG_WAIT: BatchWait = { pause: 2000, longest: 30000 };

/**
 * Gathers the changes into batches, and has `read` read each batch. While one is read, the
 * next gathers what changes, however long that takes: at most one batch waits.
 */
export class DiskBatches {
    /** The batch that gathers changes: none while nothing changed since the last one started. */
    private waiting:
        { changes: Map<string, DiskEvent>; due: number; start: () => Promise<boolean> } | undefined;
    private timer: ReturnType<typeof setTimeout> | undefined;
    /** Whether the wait of the batch that gathers changes is over. */
    private waited = false;
    private reading = false;
    private disposed = false;

    constructor(
        /** Reads a batch, and says whether the marks changed. */
        private readonly read: (changes: DiskChanges) => Promise<boolean>,
        private readonly wait = WAIT
    ) {}

    /**
     * Adds a change to the batch that waits, and starts its pause again. A path created in the
     * batch stays `created`, whatever follows: it can be a folder, whose files are to be read. The
     * call that starts a batch gives what `read` says of it, and the others `false`, so that the
     * marks are drawn once.
     */
    add(uri: string, event: DiskEvent): Promise<boolean> {
        if (this.disposed) {
            return Promise.resolve(false);
        }
        if (this.waiting) {
            const { changes } = this.waiting;
            changes.set(uri, changes.get(uri) === 'created' ? 'created' : event);
            this.startTimer();
            return Promise.resolve(false);
        }
        return new Promise((resolve) => {
            const changes = new Map([[uri, event]]);
            this.waiting = {
                changes,
                due: Date.now() + this.wait.longest,
                start: () => {
                    const read = this.read(changes);
                    resolve(read);
                    return read;
                },
            };
            this.startTimer();
        });
    }

    /** Drops the batch that waits: no change is read from now on. */
    dispose(): void {
        this.disposed = true;
        clearTimeout(this.timer);
        this.waiting = undefined;
    }

    private startTimer(): void {
        clearTimeout(this.timer);
        this.waited = false;
        const left = this.waiting!.due - Date.now();
        this.timer = setTimeout(
            () => {
                this.waited = true;
                this.startIfReady();
            },
            Math.max(0, Math.min(this.wait.pause, left))
        );
    }

    /** Has the batch that waits read, once its wait is over and no other is read. */
    private startIfReady(): void {
        if (!this.waiting || !this.waited || this.reading) {
            return;
        }
        const { start } = this.waiting;
        this.waiting = undefined;
        this.reading = true;
        const over = () => {
            this.reading = false;
            this.startIfReady();
        };
        start().then(over, over);
    }
}
