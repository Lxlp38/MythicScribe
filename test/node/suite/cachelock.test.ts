import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { withCacheLock } from '../cacheLock';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

suite('withCacheLock', () => {
    let cachePath: string;

    setup(() => {
        cachePath = fs.mkdtempSync(path.join(os.tmpdir(), 'cachelock-'));
    });

    teardown(() => {
        fs.rmSync(cachePath, { recursive: true, force: true });
    });

    test('runs concurrent callers one at a time', async () => {
        let active = 0;
        let maxActive = 0;
        const work = async () => {
            active++;
            maxActive = Math.max(maxActive, active);
            await sleep(50);
            active--;
        };

        await Promise.all([
            withCacheLock(cachePath, work, { pollMs: 5 }),
            withCacheLock(cachePath, work, { pollMs: 5 }),
            withCacheLock(cachePath, work, { pollMs: 5 }),
        ]);

        assert.strictEqual(maxActive, 1);
    });

    test('returns what the work returns', async () => {
        assert.strictEqual(await withCacheLock(cachePath, async () => 'done'), 'done');
    });

    test('releases the lock when the work throws', async () => {
        await assert.rejects(
            withCacheLock(cachePath, async () => {
                throw new Error('download failed');
            })
        );

        const result = await withCacheLock(cachePath, async () => 'next', { pollMs: 5 });
        assert.strictEqual(result, 'next');
    });

    test('takes over a lock left by a run that died', async () => {
        const lock = path.join(cachePath, '.download-lock');
        fs.mkdirSync(lock);
        const old = new Date(Date.now() - 60_000);
        fs.utimesSync(lock, old, old);

        const result = await withCacheLock(cachePath, async () => 'took over', {
            pollMs: 5,
            staleMs: 1_000,
        });
        assert.strictEqual(result, 'took over');
    });

    test('creates the cache folder when it is missing', async () => {
        const missing = path.join(cachePath, 'not-yet');
        await withCacheLock(missing, async () => undefined);
        assert.ok(fs.existsSync(missing));
    });
});
