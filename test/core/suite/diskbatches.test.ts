import * as assert from 'assert';

import * as sinon from 'sinon';

import { DiskBatches, type DiskEvent } from '../../../src/core/mythicnodes/diskBatches';

// A pull changes hundreds of files, and the watcher tells of them in several goes.
suite('The changes on disk gathered into batches', () => {
    let clock: sinon.SinonFakeTimers;
    /** The URIs of each batch read. */
    let read: string[][];
    /** What happened to each of those URIs. */
    let events: DiskEvent[];
    /** What the reading of a batch waits for, if anything. */
    let reading: Promise<void> | undefined;
    let batches: DiskBatches;

    setup(() => {
        clock = sinon.useFakeTimers();
        read = [];
        events = [];
        reading = undefined;
        batches = new DiskBatches(
            async (changes) => {
                read.push([...changes.keys()]);
                events.push(...changes.values());
                await reading;
                return true;
            },
            { pause: 300, longest: 1000 }
        );
    });

    teardown(() => clock.restore());

    test('the changes are read together once none came for a pause, each URI once', () => {
        void batches.add('a', 'changed');
        clock.tick(200);
        void batches.add('b', 'changed');
        void batches.add('a', 'changed');
        clock.tick(299);
        assert.deepStrictEqual(read, []);

        clock.tick(1);
        assert.deepStrictEqual(read, [['a', 'b']]);
    });

    test('changes that never pause are read once the longest wait is over', async () => {
        for (let ms = 0; ms < 1100; ms += 100) {
            void batches.add(`at ${ms}`, 'changed');
            await clock.tickAsync(100);
        }
        assert.deepStrictEqual(
            read.map((uris) => uris.length),
            [10]
        );

        await clock.tickAsync(300);
        assert.deepStrictEqual(read[1], ['at 1000']);
    });

    test('only the change that starts a batch is told what the batch changed', async () => {
        const answers = Promise.all([batches.add('a', 'changed'), batches.add('b', 'changed')]);
        clock.tick(300);

        assert.deepStrictEqual(await answers, [true, false]);
    });

    test('a path created and then deleted or changed in one batch stays created: it can be a folder', () => {
        void batches.add('a', 'created');
        void batches.add('a', 'deleted');
        void batches.add('b', 'deleted');
        void batches.add('b', 'created');
        clock.tick(300);

        assert.deepStrictEqual(events, ['created', 'created']);
    });

    test('while a batch is read, one batch gathers every change, and is read after it', async () => {
        let end!: () => void;
        reading = new Promise((resolve) => {
            end = resolve;
        });
        const first = batches.add('a', 'changed');
        clock.tick(300);
        void batches.add('b', 'changed');
        clock.tick(5000);
        void batches.add('c', 'changed');
        clock.tick(5000);
        assert.deepStrictEqual(read, [['a']]);

        end();
        await first;
        await clock.tickAsync(0);
        assert.deepStrictEqual(read, [['a'], ['b', 'c']]);
    });

    test('a batch whose pause is not over when the one before ends waits for it', async () => {
        let end!: () => void;
        reading = new Promise((resolve) => {
            end = resolve;
        });
        void batches.add('a', 'changed');
        clock.tick(300);
        void batches.add('b', 'changed');
        end();
        await clock.tickAsync(299);
        assert.deepStrictEqual(read, [['a']]);

        await clock.tickAsync(1);
        assert.deepStrictEqual(read, [['a'], ['b']]);
    });

    test('a batch that fails leaves the next ones to be read', async () => {
        reading = Promise.reject(new Error('no disk'));
        const failed = assert.rejects(batches.add('a', 'changed'), /no disk/);
        await clock.tickAsync(300);
        await failed;
        reading = undefined;
        void batches.add('b', 'changed');
        await clock.tickAsync(300);

        assert.deepStrictEqual(read, [['a'], ['b']]);
    });

    test('once disposed, reads nothing more', () => {
        void batches.add('a', 'changed');
        batches.dispose();
        void batches.add('b', 'changed');
        clock.tick(1000);

        assert.deepStrictEqual(read, []);
    });
});
