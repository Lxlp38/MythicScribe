import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
    type DatasetOfCustom,
    readCustomDatasets,
} from '../../../src/core/datasets/customDatasets';
import { type DatasetHost } from '../../../src/core/datasets/datasetHost';
import { type CoreLogger, setLogger } from '../../../src/core/log';
import { type CustomDataset, setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';

const url = 'https://example.com/mechanics.json';

/** A Custom dataset file of one Mechanic, in the old shape. */
function mechanicFile(name: string): string {
    return JSON.stringify([
        {
            plugin: 'MythicMobs',
            class: name,
            name: [name],
            description: '',
            link: '',
            attributes: [],
        },
    ]);
}

/** A Custom dataset of the Dataset shape, with these Datasets by path. */
function datasetsFile(datasets: Record<string, unknown>): string {
    return JSON.stringify({ shape: 3, datasets });
}

/** A Custom dataset of the Dataset shape of one Mechanic. */
function datasetsOf(name: string): string {
    return datasetsFile({ 'mechanics/Custom.json': JSON.parse(mechanicFile(name)) });
}

/** A Mechanic of the old shape and of today's, with these fields in place of its own. */
function mechanicWith(fields: Record<string, unknown>): Record<string, unknown> {
    return { ...JSON.parse(mechanicFile('second'))[0], ...fields };
}

/** An Option of a Schema, with these fields in place of its own. */
function option(fields: Record<string, unknown>): Record<string, unknown> {
    return { type: 'string', description: '', ...fields };
}

/** A File type, with these fields in place of its own. */
function fileType(fields: Record<string, unknown>): Record<string, unknown> {
    return { title: 'Zzz', plugin: 'MythicMobs', ...fields };
}

/** The names of the Mechanics that the files hold, in order. */
function mechanicNames(files: DatasetOfCustom[]): string[] {
    return files.flatMap((file) =>
        'mechanics' in file ? file.mechanics.map((m) => m.name[0]) : []
    );
}

// The last copy that could be read of each Custom dataset at a URL, kept in the storage that
// every window shares.
suite('The stored copies of Custom datasets at a URL', () => {
    let storage: string;
    let customDatasets: CustomDataset[];
    /** What each URL answers: a Response, or an error when the network fails. */
    let answers: Map<string, () => Response>;
    let sent: { url: string; headers: Headers }[];
    let warnings: string[];
    let errors: string[];

    setup(() => {
        storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        customDatasets = [{ elementType: 'Mechanic', source: 'Link', pathOrUrl: url }];
        setSettings(defaultSettings({ customDatasets: () => Promise.resolve(customDatasets) }));
        answers = new Map();
        sent = [];
        warnings = [];
        errors = [];
        const nothing = () => undefined;
        setLogger({
            trace: nothing,
            debug: nothing,
            info: nothing,
            warn: (message) => warnings.push(message),
            error: (error, message) => errors.push(`${message}: ${String(error)}`),
        } satisfies CoreLogger);
    });

    teardown(() => {
        setSettings(defaultSettings());
        setLogger({
            trace: () => undefined,
            debug: () => undefined,
            info: () => undefined,
            warn: () => undefined,
            error: () => undefined,
        });
        fs.rmSync(storage, { recursive: true });
    });

    function host(runtime: DatasetHost['runtime'] = 'desktop'): DatasetHost {
        return {
            ...nodeDatasetHost(storage),
            runtime,
            fetch: (input, init) => {
                const to = String(input);
                sent.push({ url: to, headers: new Headers(init?.headers) });
                const answer = answers.get(to);
                if (!answer) {
                    return Promise.reject(new TypeError('fetch failed'));
                }
                return Promise.resolve(answer());
            },
        };
    }

    function answer(to: string, text: string, status = 200, etag?: string) {
        answers.set(
            to,
            // A 304 has no body.
            () =>
                new Response(status === 304 ? null : text, {
                    status,
                    headers: etag ? { ETag: etag } : {},
                })
        );
    }

    test('offline, a Custom dataset loaded once before loads from its stored copy, and the log says so', async () => {
        answer(url, mechanicFile('first'));
        await readCustomDatasets(host());
        answers.clear();

        const files = await readCustomDatasets(host());

        assert.deepStrictEqual(mechanicNames(files), ['first']);
        assert.deepStrictEqual(errors, []);
        assert.strictEqual(warnings.length, 1);
        assert.match(warnings[0], /stored copy/);
        assert.ok(warnings[0].includes(url), warnings[0]);
    });

    test('on the desktop, the next load asks with the stored ETag, and 304 loads the stored copy', async () => {
        answer(url, mechanicFile('first'), 200, '"first"');
        await readCustomDatasets(host());
        answer(url, '', 304);

        const files = await readCustomDatasets(host());

        assert.deepStrictEqual(
            sent.map(({ headers }) => headers.get('If-None-Match')),
            [null, '"first"']
        );
        assert.deepStrictEqual(mechanicNames(files), ['first']);
        assert.deepStrictEqual([...warnings, ...errors], []);
    });

    test('in the browser, the next load sends no If-None-Match', async () => {
        answer(url, mechanicFile('first'), 200, '"first"');
        await readCustomDatasets(host('web'));
        await readCustomDatasets(host('web'));

        assert.deepStrictEqual(
            sent.map(({ headers }) => headers.get('If-None-Match')),
            [null, null]
        );
    });

    test('a newer answer replaces the stored copy', async () => {
        answer(url, mechanicFile('first'), 200, '"first"');
        await readCustomDatasets(host());
        answer(url, mechanicFile('second'), 200, '"second"');
        assert.deepStrictEqual(mechanicNames(await readCustomDatasets(host())), ['second']);
        answers.clear();

        const files = await readCustomDatasets(host());

        assert.deepStrictEqual(mechanicNames(files), ['second']);
    });

    for (const [title, text, status] of [
        ['half a file', mechanicFile('broken').slice(0, 40), 200],
        ['text that is no JSON', 'Not found', 200],
        ['JSON that is no Custom dataset', JSON.stringify({ version: 3, data: [] }), 200],
        ['a 500', mechanicFile('broken'), 500],
    ] as const) {
        test(`an answer of ${title} keeps the stored copy`, async () => {
            answer(url, mechanicFile('first'), 200, '"first"');
            await readCustomDatasets(host());
            answer(url, text, status, '"broken"');

            const files = await readCustomDatasets(host());
            answers.clear();
            const offline = await readCustomDatasets(host());

            assert.deepStrictEqual(mechanicNames(files), ['first']);
            assert.deepStrictEqual(mechanicNames(offline), ['first']);
            assert.ok(warnings[0].includes(url), warnings[0]);
            assert.deepStrictEqual(errors, []);
        });
    }

    for (const [title, text] of [
        ['another shape', JSON.stringify({ shape: 4, datasets: {} })],
        ['neither a Bundle nor a Custom dataset', JSON.stringify({ datasets: {} })],
    ] as const) {
        test(`a Custom dataset of the Dataset shape whose new answer is of ${title} keeps the stored copy`, async () => {
            customDatasets = [{ source: 'Link', pathOrUrl: url }];
            answer(url, datasetsOf('first'), 200, '"first"');
            await readCustomDatasets(host());
            answer(url, text, 200, '"broken"');

            const files = await readCustomDatasets(host());

            assert.deepStrictEqual(mechanicNames(files), ['first']);
            assert.ok(warnings[0].includes(url), warnings[0]);
            assert.deepStrictEqual(errors, []);
        });
    }

    test('a Custom dataset of the Dataset shape whose new answer has a Dataset that cannot be read keeps the stored copy', async () => {
        customDatasets = [{ source: 'Link', pathOrUrl: url }];
        answer(url, datasetsOf('first'), 200, '"first"');
        await readCustomDatasets(host());
        answer(
            url,
            datasetsFile({
                'mechanics/Custom.json': JSON.parse(mechanicFile('second')),
                'mechanics/Broken.json': 'oops',
            }),
            200,
            '"broken"'
        );

        const files = await readCustomDatasets(host());
        answers.clear();
        const offline = await readCustomDatasets(host());

        assert.deepStrictEqual(mechanicNames(files), ['first']);
        assert.deepStrictEqual(mechanicNames(offline), ['first']);
        assert.ok(warnings[0].includes(url), warnings[0]);
        assert.ok(warnings[0].includes('mechanics/Broken.json'), warnings[0]);
        assert.deepStrictEqual(errors, []);
    });

    test('a Custom dataset of the Dataset shape whose new answer has a Mechanic without its fields keeps the stored copy', async () => {
        customDatasets = [{ source: 'Link', pathOrUrl: url }];
        answer(url, datasetsOf('first'), 200, '"first"');
        await readCustomDatasets(host());
        answer(url, datasetsFile({ 'mechanics/Custom.json': [{}] }), 200, '"broken"');

        const files = await readCustomDatasets(host());
        answers.clear();
        const offline = await readCustomDatasets(host());

        assert.deepStrictEqual(mechanicNames(files), ['first']);
        assert.deepStrictEqual(mechanicNames(offline), ['first']);
        assert.ok(warnings[0].includes(url), warnings[0]);
        assert.ok(warnings[0].includes('mechanics/Custom.json'), warnings[0]);
        assert.deepStrictEqual(errors, []);
    });

    // What the steps after the readers would fail on, or read wrong, once the Datasets are put in
    // use: none of it replaces a stored copy.
    for (const [title, path, dataset] of [
        ['a Mechanic that is null', 'mechanics/Custom.json', [null]],
        [
            'a Mechanic whose name is no list',
            'mechanics/Custom.json',
            [mechanicWith({ name: 'x' })],
        ],
        [
            'a Mechanic whose class is no text',
            'mechanics/Custom.json',
            [mechanicWith({ class: 1 })],
        ],
        [
            'a Mechanic whose plugin is no text',
            'mechanics/Custom.json',
            [mechanicWith({ plugin: 1 })],
        ],
        [
            'a Mechanic whose names is no text',
            'mechanics/Custom.json',
            [mechanicWith({ names: 1 })],
        ],
        [
            'a Mechanic whose attributes are no list',
            'mechanics/Custom.json',
            [mechanicWith({ attributes: {} })],
        ],
        [
            'an Attribute that is null',
            'mechanics/Custom.json',
            [mechanicWith({ attributes: [null] })],
        ],
        [
            'an Attribute whose name is no list',
            'mechanics/Custom.json',
            [mechanicWith({ attributes: [{ name: 'x' }] })],
        ],
        [
            'an Attribute whose enum is no text',
            'mechanics/Custom.json',
            [mechanicWith({ attributes: [{ name: ['x'], enum: 1 }] })],
        ],
        [
            'an Attribute whose values hold null',
            'mechanics/Custom.json',
            [mechanicWith({ attributes: [{ name: ['x'], values: [null] }] })],
        ],
        ['an Enum value that is null', 'mythic/zzzenum.json', { A: null }],
        ['an Enum value whose name is no list', 'mythic/zzzenum.json', { A: { name: 'b' } }],
        [
            'an Enum value whose attributes are no list',
            'mythic/zzzenum.json',
            { A: { attributes: {} } },
        ],
        [
            'an Enum value with an Attribute whose name is no list',
            'mythic/zzzenum.json',
            { A: { attributes: [{ name: 'x' }] } },
        ],
        [
            'an Option whose aliases are no list',
            'schemas/zzzschema.json',
            { Opt: option({ aliases: 'x' }) },
        ],
        [
            'an Option whose values hold null',
            'schemas/zzzschema.json',
            { Opt: option({ values: [null] }) },
        ],
        [
            'an Option whose triggers are no list',
            'schemas/zzzschema.json',
            { Opt: option({ triggers: 'x' }) },
        ],
        [
            'an Option whose extends is no text',
            'schemas/zzzschema.json',
            { Opt: option({ type: 'section', extends: 1 }) },
        ],
        [
            'an Option of a section that is null',
            'schemas/zzzschema.json',
            { Opt: option({ type: 'section', keys: { Inner: null } }) },
        ],
        [
            'an Option of a section whose aliases are no list',
            'schemas/zzzschema.json',
            { Opt: option({ type: 'section', keys: { Inner: option({ aliases: 'x' }) } }) },
        ],
        [
            'a part of a tuple that is null',
            'schemas/zzzschema.json',
            { Opt: option({ type: 'tuple', parts: [null] }) },
        ],
        [
            'a File type whose identifiers are no list',
            'meta/filetypes.json',
            { zzz: fileType({ identifiers: 'x' }) },
        ],
        [
            'a File type whose folder is no text',
            'meta/filetypes.json',
            { zzz: fileType({ folder: 1 }) },
        ],
        [
            'a File type whose sections are not text',
            'meta/filetypes.json',
            { zzz: fileType({ sections: { a: 1 } }) },
        ],
        ['a Composed Enum part that is null', 'composed/zzz.json', { parts: [null] }],
        [
            'a Composed Enum part of no known source',
            'composed/zzz.json',
            { parts: [{ source: 'custom', values: {} }] },
        ],
        [
            'a Composed Enum part of an Enum without its name',
            'composed/zzz.json',
            { parts: [{ source: 'enum' }] },
        ],
        [
            'a Composed Enum part whose prefix is no text',
            'composed/zzz.json',
            { parts: [{ source: 'enum', enum: 'a', prefix: 1 }] },
        ],
        [
            'a Composed Enum part of Nodes whose where has no option',
            'composed/zzz.json',
            { parts: [{ source: 'nodes', fileType: 'mob', where: {} }] },
        ],
        [
            'a Placeholder whose returnType is no text',
            'placeholders/ZzzPlugin.json',
            { 'a.b': { aliases: [], description: '', returnType: 1 } },
        ],
        [
            'a Placeholder whose description is no text',
            'placeholders/ZzzPlugin.json',
            { 'a.b': { aliases: [], description: 1, returnType: 'X' } },
        ],
        [
            'a Meta keyword whose returnValue is no text',
            'placeholders/metakeywords.json',
            [{ keyword: 'k', originType: 'A', returnType: 'B', returnValue: 1 }],
        ],
    ] as const) {
        test(`a Custom dataset of the Dataset shape whose new answer has ${title} keeps the stored copy`, async () => {
            customDatasets = [{ source: 'Link', pathOrUrl: url }];
            answer(url, datasetsOf('first'), 200, '"first"');
            await readCustomDatasets(host());
            answer(url, datasetsFile({ [path]: dataset }), 200, '"broken"');

            const files = await readCustomDatasets(host());

            assert.deepStrictEqual(mechanicNames(files), ['first']);
            assert.ok(warnings[0].includes(path), warnings[0]);
            assert.deepStrictEqual(errors, []);
        });
    }

    for (const [title, elementType, content] of [
        ['a Mechanic whose name is no list', 'Mechanic', [mechanicWith({ name: 'x' })]],
        [
            'an Attribute whose name is no list',
            'Mechanic',
            [mechanicWith({ attributes: [{ name: 'x' }] })],
        ],
        ['an Enum value that is null', 'Enum', { A: null }],
        ['an Enum value whose name is no list', 'Enum', { version: 2, data: { A: { name: 'b' } } }],
    ] as const) {
        test(`a Custom dataset of the old format whose new answer has ${title} keeps the stored copy`, async () => {
            customDatasets = [{ elementType, source: 'Link', pathOrUrl: url }];
            const first =
                elementType === 'Enum' ? JSON.stringify({ A: {} }) : mechanicFile('first');
            answer(url, first, 200, '"first"');
            const before = await readCustomDatasets(host());
            answer(url, JSON.stringify(content), 200, '"broken"');

            const files = await readCustomDatasets(host());

            assert.deepStrictEqual(files, before);
            assert.ok(warnings[0].includes(url), warnings[0]);
            assert.deepStrictEqual(errors, []);
        });
    }

    test('with no stored copy, an answer with a Dataset that cannot be read loads the Datasets that can, and is not stored', async () => {
        customDatasets = [{ source: 'Link', pathOrUrl: url }];
        answer(
            url,
            datasetsFile({
                'mechanics/Custom.json': JSON.parse(mechanicFile('first')),
                'mechanics/Broken.json': 'oops',
            })
        );

        const files = await readCustomDatasets(host());
        const loadErrors = [...errors];
        answers.clear();
        const offline = await readCustomDatasets(host());

        assert.deepStrictEqual(mechanicNames(files), ['first']);
        assert.strictEqual(loadErrors.length, 1);
        assert.ok(loadErrors[0].includes('mechanics/Broken.json'), loadErrors[0]);
        assert.ok(loadErrors[0].includes(url), loadErrors[0]);
        assert.deepStrictEqual(mechanicNames(offline), []);
    });

    test('a new answer with a path that the loader leaves out replaces the stored copy', async () => {
        customDatasets = [{ source: 'Link', pathOrUrl: url }];
        answer(url, datasetsOf('first'), 200, '"first"');
        await readCustomDatasets(host());
        answer(
            url,
            datasetsFile({
                'mechanics/Custom.json': JSON.parse(mechanicFile('second')),
                'meta/plugins.json': ['MythicMobs'],
                'nowhere/Custom.json': {},
            }),
            200,
            '"second"'
        );
        await readCustomDatasets(host());
        answers.clear();

        const offline = await readCustomDatasets(host());

        assert.deepStrictEqual(mechanicNames(offline), ['second']);
        assert.deepStrictEqual(errors, []);
    });

    test('with no stored copy, a Custom dataset that cannot be downloaded is left out, and its error names it', async () => {
        const files = await readCustomDatasets(host());

        assert.deepStrictEqual(files, []);
        assert.strictEqual(errors.length, 1);
        assert.ok(errors[0].includes(url), errors[0]);
    });

    test('a Bundle at a URL, and each URL it lists, load from their stored copies offline', async () => {
        const bundle = 'https://example.com/datasets/bundle.json';
        customDatasets = [{ elementType: 'Bundle', source: 'Link', pathOrUrl: bundle }];
        answer(
            bundle,
            JSON.stringify([
                { elementType: 'Mechanic', source: 'Link', pathOrUrl: './inner.json' },
                { elementType: 'Mechanic', source: 'Link', pathOrUrl: url },
            ])
        );
        answer('https://example.com/datasets/inner.json', mechanicFile('inner'));
        answer(url, mechanicFile('listed'));
        await readCustomDatasets(host());
        answers.clear();

        const files = await readCustomDatasets(host());

        assert.deepStrictEqual(mechanicNames(files), ['inner', 'listed']);
        assert.strictEqual(warnings.length, 3);
        assert.deepStrictEqual(errors, []);
    });

    /** A URL that only the broken answers of a Bundle list. */
    const other = 'https://example.com/other.json';
    for (const [elementType, title] of [
        ['Bundle', 'with elementType Bundle'],
        [undefined, 'without elementType'],
    ] as const) {
        for (const [what, entries] of [
            ['null', [null]],
            ['an entry without pathOrUrl', [{ source: 'Link' }]],
            ['an entry of another source', [{ source: 'Ftp', pathOrUrl: other }]],
            ['an entry of another elementType', [{ elementType: 'Pack', pathOrUrl: other }]],
        ] as const) {
            test(`a Bundle ${title} whose new answer lists ${what} keeps the stored copy`, async () => {
                const bundle = 'https://example.com/datasets/bundle.json';
                customDatasets = [{ elementType, source: 'Link', pathOrUrl: bundle }];
                answer(
                    bundle,
                    JSON.stringify([{ elementType: 'Mechanic', source: 'Link', pathOrUrl: url }])
                );
                answer(url, mechanicFile('listed'));
                await readCustomDatasets(host());
                answer(bundle, JSON.stringify(entries));
                answer(other, mechanicFile('other'));

                const files = await readCustomDatasets(host());
                answers.clear();
                const offline = await readCustomDatasets(host());

                assert.deepStrictEqual(mechanicNames(files), ['listed']);
                assert.deepStrictEqual(mechanicNames(offline), ['listed']);
                assert.ok(warnings[0].includes(bundle), warnings[0]);
                assert.deepStrictEqual(errors, []);
            });
        }
    }

    suite('a stored copy that no load has used for 30 days', () => {
        const other = 'https://example.com/other.json';
        const day = 24 * 60 * 60 * 1000;

        /** Makes every file of the storage as old as if no load had used it for these days. */
        function age(days: number) {
            const when = new Date(Date.now() - days * day);
            for (const file of fs.readdirSync(storage, { recursive: true, encoding: 'utf8' })) {
                fs.utimesSync(path.join(storage, file), when, when);
            }
        }

        /** Loads the Custom datasets at these URLs, offline. */
        async function offline(...urls: string[]): Promise<string[]> {
            answers.clear();
            customDatasets = urls.map((at) => ({
                elementType: 'Mechanic',
                source: 'Link',
                pathOrUrl: at,
            }));
            return mechanicNames(await readCustomDatasets(host()));
        }

        test('is deleted at the next load, though this window does not name it', async () => {
            answer(url, mechanicFile('first'));
            await readCustomDatasets(host());
            age(31);
            customDatasets = [{ elementType: 'Mechanic', source: 'Link', pathOrUrl: other }];
            answer(other, mechanicFile('other'));
            await readCustomDatasets(host());

            assert.deepStrictEqual(await offline(url, other), ['other']);
        });

        test('is kept when it was used within them, though this window does not name it', async () => {
            answer(url, mechanicFile('first'));
            await readCustomDatasets(host());
            age(29);
            customDatasets = [];
            await readCustomDatasets(host());

            assert.deepStrictEqual(await offline(url), ['first']);
        });

        test('is kept when this load uses it', async () => {
            answer(url, mechanicFile('first'));
            await readCustomDatasets(host());
            age(31);
            await offline(url);

            assert.deepStrictEqual(await offline(url), ['first']);
        });
    });
});
