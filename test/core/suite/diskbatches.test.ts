import * as assert from 'assert';

import * as sinon from 'sinon';

import { DiskBatches } from '../../../src/core/mythicnodes/diskBatches';

// A pull changes hundreds of files, and the watcher tells of them in several goes.
suite('The changes on disk gathered into batches', () => {
    let clock: sinon.SinonFakeTimers;
    /** The URIs of each batch read. */
    let read: string[][];
    let batches: DiskBatches;

    setup(() => {
        clock = sinon.useFakeTimers();
        read = [];
        batches = new DiskBatches(
            (uris) => {
                read.push(uris);
                return Promise.resolve(true);
            },
            { pause: 300, longest: 1000 }
        );
    });

    teardown(() => clock.restore());

    test('the changes are read together once none came for a pause, each URI once', () => {
        void batches.add('a');
        clock.tick(200);
        void batches.add('b');
        void batches.add('a');
        clock.tick(299);
        assert.deepStrictEqual(read, []);

        clock.tick(1);
        assert.deepStrictEqual(read, [['a', 'b']]);
    });

    test('changes that never pause are read once the longest wait is over', () => {
        for (let ms = 0; ms < 1100; ms += 100) {
            void batches.add(`at ${ms}`);
            clock.tick(100);
        }
        assert.deepStrictEqual(
            read.map((uris) => uris.length),
            [10]
        );

        clock.tick(300);
        assert.deepStrictEqual(read[1], ['at 1000']);
    });

    test('only the change that starts a batch is told what the batch changed', async () => {
        const answers = Promise.all([batches.add('a'), batches.add('b')]);
        clock.tick(300);

        assert.deepStrictEqual(await answers, [true, false]);
    });

    test('once disposed, reads nothing more', () => {
        void batches.add('a');
        batches.dispose();
        void batches.add('b');
        clock.tick(1000);

        assert.deepStrictEqual(read, []);
    });
});
