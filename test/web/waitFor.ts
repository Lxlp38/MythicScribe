/**
 * Asks until `ok` holds, and returns that answer. When `ok` does not hold within `ms`, fails with
 * `what` it waited for and the last answer, rather than handing that answer on. The web tests'
 * twin of `waitFor` in test/node/index.ts, which they cannot import: it loads Mocha and Node's
 * modules, which the browser lacks.
 */
export async function waitFor<T>(
    what: string,
    ask: () => T | PromiseLike<T>,
    ok: (found: T) => boolean,
    ms = 5000
): Promise<T> {
    const deadline = Date.now() + ms;
    for (;;) {
        const found = await ask();
        if (ok(found)) {
            return found;
        }
        if (Date.now() >= deadline) {
            const last = JSON.stringify(found)?.slice(0, 500);
            throw new Error(`waited ${ms} ms for ${what}; the last answer was ${last}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
}
