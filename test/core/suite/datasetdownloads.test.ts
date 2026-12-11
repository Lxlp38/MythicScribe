import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
    downloadNewerDatasets,
    readPublishedDatasets,
} from '../../../src/core/datasets/datasetCopies';
import { type DatasetHost } from '../../../src/core/datasets/datasetHost';
import { PUBLISHED_DATASETS_URL } from '../../../src/core/datasets/publishedDatasets';
import { getLogger, setLogger } from '../../../src/core/log';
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

suite('jsDelivr when raw fails', () => {
    const JSDELIVR_URL =
        'https://cdn.jsdelivr.net/gh/MythicScribe/MythicScribe-Data@published/datasets-v3.json';
    let storage: string;
    let build: number;
    /** Each request, in order: its URL and what it was sent with. */
    let requests: { url: string; init: RequestInit | undefined }[];
    /** How each host answers the next request. */
    let raw: () => Promise<Response>;
    let jsdelivr: () => Promise<Response>;

    suiteSetup(() => {
        build = readShippedFile().build;
    });

    setup(() => {
        storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        setSettings(defaultSettings({ datasetSource: () => 'GitHub' }));
        requests = [];
        raw = () => Promise.reject(new Error('raw was not expected to be asked'));
        jsdelivr = () => Promise.reject(new Error('jsDelivr was not expected to be asked'));
    });

    teardown(() => {
        setSettings(defaultSettings());
        fs.rmSync(storage, { recursive: true });
    });

    /** A host out of Test mode, on the desktop unless told, whose network is `raw` and `jsdelivr`. */
    function hostIn(runtime: DatasetHost['runtime'] = 'desktop'): DatasetHost {
        return {
            ...nodeDatasetHost(storage),
            testMode: false,
            runtime,
            fetch: (input, init) => {
                const url = String(input);
                requests.push({ url, init });
                return new URL(url).host === 'raw.githubusercontent.com' ? raw() : jsdelivr();
            },
        };
    }

    /** The text of the shipped Published datasets, with this build number. */
    function published(withBuild: number): string {
        return JSON.stringify({ ...readShippedFile(), build: withBuild });
    }

    function sent(text: string, etag?: string): Promise<Response> {
        const headers: Record<string, string> = etag ? { ETag: etag } : {};
        return Promise.resolve(new Response(text, { status: 200, headers }));
    }

    function answered(status: number): Promise<Response> {
        return Promise.resolve(new Response(null, { status }));
    }

    const hostFailures: [string, () => Promise<Response>][] = [
        ['429', () => answered(429)],
        ['500', () => answered(500)],
        ['a network error', () => Promise.reject(new TypeError('fetch failed'))],
    ];
    for (const [failure, answer] of hostFailures) {
        test(`${failure} from raw asks jsDelivr once, and its newer file is used`, async () => {
            const host = hostIn();
            raw = answer;
            jsdelivr = () => sent(published(build + 1));
            const downloaded = await downloadNewerDatasets(host, build);
            assert.deepStrictEqual(
                requests.map(({ url }) => url),
                [PUBLISHED_DATASETS_URL, JSDELIVR_URL]
            );
            assert.strictEqual(downloaded, true);
            assert.strictEqual((await readPublishedDatasets(host))?.build, build + 1);
        });
    }

    const answers: [string, () => Promise<Response>][] = [
        ['304', () => answered(304)],
        ['404', () => answered(404)],
        ['a file that cannot be read', () => sent(published(build + 1).slice(0, 100_000))],
    ];
    for (const [answer, give] of answers) {
        test(`${answer} from raw asks jsDelivr nothing`, async () => {
            raw = give;
            jsdelivr = () => sent(published(build + 1));
            await downloadNewerDatasets(hostIn(), build);
            assert.deepStrictEqual(
                requests.map(({ url }) => url),
                [PUBLISHED_DATASETS_URL]
            );
        });
    }

    test('an older build from jsDelivr is not written', async () => {
        const host = hostIn();
        raw = () => sent(published(build + 2));
        await downloadNewerDatasets(host, build);
        raw = () => answered(503);
        jsdelivr = () => sent(published(build + 1));
        assert.strictEqual(await downloadNewerDatasets(host, build + 2), false);
        assert.strictEqual((await readPublishedDatasets(host))?.build, build + 2);
    });

    test("after an answer of jsDelivr, raw is asked with raw's ETag, never jsDelivr's", async () => {
        const host = hostIn();
        raw = () => sent(published(build), '"raw"');
        await downloadNewerDatasets(host, build);
        raw = () => answered(500);
        jsdelivr = () => sent(published(build + 1), '"jsdelivr"');
        await downloadNewerDatasets(host, build);
        raw = () => answered(304);
        await downloadNewerDatasets(host, build + 1);
        const lastToRaw = requests.at(-1)!;
        assert.strictEqual(lastToRaw.url, PUBLISHED_DATASETS_URL);
        assert.strictEqual(new Headers(lastToRaw.init?.headers).get('If-None-Match'), '"raw"');
    });

    test('jsDelivr is asked with no If-None-Match, and past the browser cache', async () => {
        for (const runtime of ['desktop', 'web'] as const) {
            const host = hostIn(runtime);
            raw = () => sent(published(build), '"raw"');
            await downloadNewerDatasets(host, build);
            raw = () => answered(500);
            jsdelivr = () => sent(published(build));
            requests = [];
            await downloadNewerDatasets(host, build);
            const toJsdelivr = requests[1];
            assert.strictEqual(toJsdelivr.url, JSDELIVR_URL);
            assert.strictEqual(toJsdelivr.init?.cache, 'no-cache', runtime);
            assert.strictEqual(
                new Headers(toJsdelivr.init?.headers).get('If-None-Match'),
                null,
                runtime
            );
        }
    });

    test('when both fail, the earlier copy stays and both errors are logged', async () => {
        const host = hostIn();
        raw = () => sent(published(build + 1));
        await downloadNewerDatasets(host, build);
        const errors: string[] = [];
        const logger = getLogger();
        setLogger({
            ...logger,
            error: (error, message) => errors.push(`${String(error)} | ${message}`),
        });
        try {
            raw = () => answered(502);
            jsdelivr = () => Promise.reject(new TypeError('fetch failed'));
            assert.strictEqual(await downloadNewerDatasets(host, build + 1), false);
        } finally {
            setLogger(logger);
        }
        assert.strictEqual((await readPublishedDatasets(host))?.build, build + 1);
        assert.strictEqual(errors.length, 2, errors.join('\n'));
        assert.ok(errors[0].includes(`${PUBLISHED_DATASETS_URL} answered 502`), errors[0]);
        assert.ok(errors[1].includes(JSDELIVR_URL), errors[1]);
        assert.ok(errors[1].includes('fetch failed'), errors[1]);
    });
});
