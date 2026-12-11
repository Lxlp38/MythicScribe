import * as assert from 'assert';

import {
    DATASET_CATALOG_FALLBACK_URL,
    DATASET_CATALOG_URL,
    downloadDatasetCatalog,
    parseDatasetCatalog,
} from '../../../src/core/datasets/datasetCatalog';

/** An entry as the catalog's schema asks for it. */
const listed = {
    id: 'someone/mobs',
    name: 'Some mobs',
    description: 'The mechanics of a plugin.',
    plugins: ['MyPlugin'],
    license: 'MIT',
    homepage: 'https://example.com/mobs',
    maintainers: ['someone'],
    url: 'https://example.com/mobs.mythicdatasets.json',
};

/** What the extension reads of `listed`. */
const read = {
    id: 'someone/mobs',
    name: 'Some mobs',
    description: 'The mechanics of a plugin.',
    plugins: ['MyPlugin'],
    license: 'MIT',
    homepage: 'https://example.com/mobs',
    url: 'https://example.com/mobs.mythicdatasets.json',
};

suite('The Dataset catalog', () => {
    test('an entry is read with its name, description, Plugins, license, homepage and url', () => {
        assert.deepStrictEqual(parseDatasetCatalog(JSON.stringify([listed])), [read]);
    });

    test('an entry needs no homepage', () => {
        const { homepage: _, ...without } = listed;
        const { homepage: __, ...readWithout } = read;
        assert.deepStrictEqual(parseDatasetCatalog(JSON.stringify([without])), [readWithout]);
    });

    test('an empty catalog lists nothing', () => {
        assert.deepStrictEqual(parseDatasetCatalog('[]'), []);
    });

    const malformed: [string, unknown][] = [
        ['no object', 'someone/mobs'],
        ['null', null],
        ['without a url', { ...listed, url: undefined }],
        ['with a url that is not https', { ...listed, url: 'http://example.com/mobs.json' }],
        ['with a url that is no URL', { ...listed, url: 'https://' }],
        ['without a name', { ...listed, name: '' }],
        ['with a description that is no text', { ...listed, description: 3 }],
        ['without a license', { ...listed, license: '' }],
        ['without Plugins', { ...listed, plugins: [] }],
        ['with a Plugin that is no text', { ...listed, plugins: ['MyPlugin', 3] }],
        ['with a homepage that is no text', { ...listed, homepage: 3 }],
        ['without an id', { ...listed, id: undefined }],
    ];
    for (const [title, entry] of malformed) {
        test(`an entry ${title} is left out, and the others are listed`, () => {
            assert.deepStrictEqual(parseDatasetCatalog(JSON.stringify([entry, listed])), [read]);
        });
    }

    for (const [title, text] of [
        ['a list in a wrapper', JSON.stringify({ entries: [listed] })],
        ['no JSON', '<html>Rate limited</html>'],
    ]) {
        test(`a catalog that is ${title} cannot be read`, () => {
            assert.throws(() => parseDatasetCatalog(text));
        });
    }
});

suite('Downloading the Dataset catalog', () => {
    /** The URL of each request, in order. */
    let asked: string[];

    setup(() => {
        asked = [];
    });

    /** A network where raw and jsDelivr answer so. */
    function network(
        raw: () => Promise<Response>,
        jsdelivr: () => Promise<Response>
    ): typeof fetch {
        return (input) => {
            const url = String(input);
            asked.push(url);
            return url === DATASET_CATALOG_URL ? raw() : jsdelivr();
        };
    }

    function sent(entries: unknown[]): Promise<Response> {
        return Promise.resolve(new Response(JSON.stringify(entries), { status: 200 }));
    }

    function answered(status: number): Promise<Response> {
        return Promise.resolve(new Response(null, { status }));
    }

    function unexpected(): Promise<Response> {
        return Promise.reject(new Error('not expected to be asked'));
    }

    test('the catalog is read from raw', async () => {
        const entries = await downloadDatasetCatalog(network(() => sent([listed]), unexpected));
        assert.deepStrictEqual(entries, [read]);
        assert.deepStrictEqual(asked, [DATASET_CATALOG_URL]);
    });

    for (const [failure, answer] of [
        ['503', () => answered(503)],
        ['429', () => answered(429)],
        ['a network error', () => Promise.reject(new TypeError('fetch failed'))],
    ] as const) {
        test(`${failure} from raw reads the catalog from jsDelivr`, async () => {
            const entries = await downloadDatasetCatalog(network(answer, () => sent([listed])));
            assert.deepStrictEqual(entries, [read]);
            assert.deepStrictEqual(asked, [DATASET_CATALOG_URL, DATASET_CATALOG_FALLBACK_URL]);
        });
    }

    test('raw and jsDelivr are asked for the catalog of the main branch of MythicScribe/Dataset-Catalog', () => {
        assert.strictEqual(
            DATASET_CATALOG_URL,
            'https://raw.githubusercontent.com/MythicScribe/Dataset-Catalog/main/catalog.json'
        );
        assert.strictEqual(
            DATASET_CATALOG_FALLBACK_URL,
            'https://cdn.jsdelivr.net/gh/MythicScribe/Dataset-Catalog@main/catalog.json'
        );
    });

    for (const [title, raw, jsdelivr] of [
        ['both fail', () => answered(500), () => answered(502)],
        [
            'neither answers',
            () => Promise.reject(new TypeError('fetch failed')),
            () => Promise.reject(new TypeError('fetch failed')),
        ],
        ['raw has no catalog', () => answered(404), unexpected],
    ] as const) {
        test(`when ${title}, the download fails`, async () => {
            await assert.rejects(downloadDatasetCatalog(network(raw, jsdelivr)));
        });
    }
});
