import * as fs from 'fs';
import * as path from 'path';

interface CacheLockOptions {
    /** How often a waiting run checks the lock again. */
    pollMs?: number;
    /** A lock older than this was left by a run that died, and is taken over. A VS Code download fits well within it. */
    staleMs?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `work` while holding a lock on a VS Code cache folder that several checkouts share.
 * @vscode/test-electron deletes an install folder before it downloads into it, so two runs
 * downloading into the same cache at once can delete each other's VS Code.
 */
export async function withCacheLock<T>(
    cachePath: string,
    work: () => Promise<T>,
    { pollMs = 1_000, staleMs = 15 * 60_000 }: CacheLockOptions = {}
): Promise<T> {
    fs.mkdirSync(cachePath, { recursive: true });
    const lock = path.join(cachePath, '.download-lock');

    // mkdir is atomic: exactly one run creates the folder, and holds the lock.
    for (;;) {
        try {
            fs.mkdirSync(lock);
            break;
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
                throw err;
            }
        }
        const heldFor =
            Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
        if (heldFor > staleMs) {
            fs.rmSync(lock, { recursive: true, force: true });
        } else {
            await sleep(pollMs);
        }
    }

    try {
        return await work();
    } finally {
        fs.rmSync(lock, { recursive: true, force: true });
    }
}
