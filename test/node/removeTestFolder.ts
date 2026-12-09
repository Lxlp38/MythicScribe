import * as fs from 'fs';

/**
 * Deletes a folder that a test made, and what is in it. VS Code may still watch the folder of a
 * document it opened or a file it read, and Windows refuses to delete it (EPERM) until VS Code
 * lets go, so this tries again for a few seconds.
 */
export function removeTestFolder(folder: string): void {
    fs.rmSync(folder, { recursive: true, maxRetries: 10 });
}
