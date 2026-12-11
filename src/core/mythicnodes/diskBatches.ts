/**
 * When the changes on disk are read: together, once they pause, as a `git pull` changes hundreds of
 * files and the watcher tells of them in several goes.
 */

/** How long the changes of a batch are waited for, in milliseconds. */
export interface BatchWait {
    /** From the last change. */
    pause: number;
    /** From the first one, however many follow: a program may never stop writing. */
    longest: number;
}

const WAIT: BatchWait = { pause: 300, longest: 2000 };

/** Gathers the URIs that changed on disk into batches, and has `read` read each batch. */
export class DiskBatches {
    /** The batch that waits: none while nothing changed since the last one. */
    private waiting: { uris: Set<string>; due: number; start: () => void } | undefined;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private disposed = false;

    constructor(
        /** Reads a batch, and says whether the marks changed. */
        private readonly read: (uris: string[]) => Promise<boolean>,
        private readonly wait = WAIT
    ) {}

    /**
     * Adds a URI to the batch that waits, and starts its pause again. The call that starts a batch
     * gives what `read` says of it, and the others `false`, so that the marks are drawn once.
     */
    add(uri: string): Promise<boolean> {
        if (this.disposed) {
            return Promise.resolve(false);
        }
        if (this.waiting) {
            this.waiting.uris.add(uri);
            this.startTimer();
            return Promise.resolve(false);
        }
        return new Promise((resolve) => {
            const uris = new Set([uri]);
            this.waiting = {
                uris,
                due: Date.now() + this.wait.longest,
                start: () => resolve(this.read([...uris])),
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
        const left = this.waiting!.due - Date.now();
        this.timer = setTimeout(
            () => {
                const { start } = this.waiting!;
                this.waiting = undefined;
                start();
            },
            Math.max(0, Math.min(this.wait.pause, left))
        );
    }
}
