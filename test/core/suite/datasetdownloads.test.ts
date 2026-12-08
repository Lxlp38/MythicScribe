import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { downloadNewerDatasets } from '../../../src/core/datasets/datasetCopies';
import { type DatasetHost } from '../../../src/core/datasets/datasetHost';
import { setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';
import { readShippedFile } from '../shippedDatasets';

suite('Newer data from GitHub, where the extension runs', () => {
    let storage: string;
    let build: number;
    /** The headers of each request, in order. */
    let sentHeaders: Headers[];

    suiteSetup(() => {
        build = readShippedFile().build;
    });

    setup(() => {
        storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        setSettings(defaultSettings({ datasetSource: () => 'GitHub' }));
        sentHeaders = [];
    });

    teardown(() => {
        setSettings(defaultSettings());
        fs.rmSync(storage, { recursive: true });
    });

    /** A host out of Test mode, where GitHub sends the data of this checkout's build. */
    function hostIn(runtime: DatasetHost['runtime']): DatasetHost {
        const text = JSON.stringify({ ...readShippedFile(), build });
        return {
            ...nodeDatasetHost(storage),
            testMode: false,
            runtime,
            fetch: (_input, init) => {
                sentHeaders.push(new Headers(init?.headers));
                return Promise.resolve(
                    new Response(text, { status: 200, headers: { ETag: '"first"' } })
                );
            },
        };
    }

    test('on the desktop, a file that has not changed is asked for with If-None-Match', async () => {
        const host = hostIn('desktop');
        await downloadNewerDatasets(host, build);
        await downloadNewerDatasets(host, build);
        assert.strictEqual(sentHeaders[1].get('If-None-Match'), '"first"');
    });

    test('in the browser, the check for newer data sends no If-None-Match', async () => {
        const host = hostIn('web');
        await downloadNewerDatasets(host, build);
        await downloadNewerDatasets(host, build);
        assert.deepStrictEqual(
            sentHeaders.map((headers) => headers.get('If-None-Match')),
            [null, null]
        );
    });
});
