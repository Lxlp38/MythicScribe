import * as assert from 'assert';

import {
    type DatasetOfCustom,
    readCustomDatasets,
} from '../../../src/core/datasets/customDatasets';
import { type CoreFileSystem } from '../../../src/core/datasets/datasetHost';
import { setLogger } from '../../../src/core/log';
import { quiet } from '../quietLogger';
import { type CustomDataset, setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';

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

/** The names of the Mechanics that the files hold, in order. */
function mechanicNames(files: DatasetOfCustom[]): string[] {
    return files.flatMap((file) =>
        'mechanics' in file ? file.mechanics.map((m) => m.name[0]) : []
    );
}

// A File entry of MythicScribe.customDatasets is a file:// URI or an absolute path, on every
// system: a Windows drive path is not a URI of scheme `C`.
suite('The paths of Custom datasets', () => {
    let customDatasets: CustomDataset[];
    let errors: string[];
    /** The files of the machine, by their file:// URI. */
    let files: Map<string, string>;

    setup(() => {
        customDatasets = [];
        errors = [];
        files = new Map();
        setSettings(defaultSettings({ customDatasets: () => Promise.resolve(customDatasets) }));
        setLogger({
            ...quiet,
            error: (error, message) => errors.push(`${message}: ${String(error)}`),
        });
    });

    teardown(() => {
        setSettings(defaultSettings());
        setLogger(quiet);
    });

    const fileSystem: CoreFileSystem = {
        readFile: (uri) => Promise.resolve(files.get(uri)),
        writeFile: () => Promise.reject(new Error('Nothing is written')),
        createDirectory: () => Promise.resolve(),
        rename: () => Promise.reject(new Error('Nothing is renamed')),
        delete: () => Promise.resolve(),
        readDirectory: () => Promise.resolve([]),
        modified: () => Promise.resolve(undefined),
    };

    function read(...entries: CustomDataset[]): Promise<DatasetOfCustom[]> {
        customDatasets = entries;
        return readCustomDatasets({
            files: fileSystem,
            storageFolder: 'file:///storage',
            runtime: 'desktop',
            fetch: () => Promise.reject(new TypeError('fetch failed')),
        });
    }

    for (const [title, pathOrUrl] of [
        ['with slashes', 'C:/datasets/mine.json'],
        ['with backslashes', 'C:\\datasets\\mine.json'],
    ]) {
        test(`an entry at a Windows drive path ${title} loads`, async () => {
            files.set('file:///c%3A/datasets/mine.json', mechanicFile('zzzdrive'));

            const datasets = await read({ elementType: 'Mechanic', source: 'File', pathOrUrl });

            assert.deepStrictEqual(errors, []);
            assert.deepStrictEqual(mechanicNames(datasets), ['zzzdrive']);
        });
    }

    test('a Bundle at a Windows drive path loads an entry at another drive path, and one relative to it', async () => {
        files.set(
            'file:///d%3A/bundles/all.json',
            JSON.stringify([
                { elementType: 'Mechanic', source: 'File', pathOrUrl: 'C:\\datasets\\mine.json' },
                { elementType: 'Mechanic', source: 'File', pathOrUrl: './beside.json' },
            ])
        );
        files.set('file:///c%3A/datasets/mine.json', mechanicFile('zzzdrive'));
        files.set('file:///d%3A/bundles/beside.json', mechanicFile('zzzbeside'));

        const datasets = await read({ source: 'File', pathOrUrl: 'D:\\bundles\\all.json' });

        assert.deepStrictEqual(errors, []);
        assert.deepStrictEqual(mechanicNames(datasets), ['zzzdrive', 'zzzbeside']);
    });

    test('an entry at a file:// URI and one at a POSIX absolute path load', async () => {
        files.set('file:///c%3A/datasets/mine.json', mechanicFile('zzzuri'));
        files.set('file:///home/me/mine.json', mechanicFile('zzzposix'));

        const datasets = await read(
            { elementType: 'Mechanic', source: 'File', pathOrUrl: 'file:///C:/datasets/mine.json' },
            { elementType: 'Mechanic', source: 'File', pathOrUrl: '/home/me/mine.json' }
        );

        assert.deepStrictEqual(errors, []);
        assert.deepStrictEqual(mechanicNames(datasets), ['zzzuri', 'zzzposix']);
    });

    for (const [title, self] of [
        ['as a relative path', './b.json'],
        ['as a Windows drive path', 'D:\\x\\b.json'],
    ]) {
        test(`a Bundle at a file:// URI that lists itself ${title} is caught at the first level`, async () => {
            files.set(
                'file:///d%3A/x/b.json',
                JSON.stringify([
                    { source: 'File', pathOrUrl: self },
                    { elementType: 'Mechanic', source: 'File', pathOrUrl: './beside.json' },
                ])
            );
            files.set('file:///d%3A/x/beside.json', mechanicFile('zzzbesideself'));

            const datasets = await read({ source: 'File', pathOrUrl: 'file:///D:/x/b.json' });

            assert.deepStrictEqual(mechanicNames(datasets), ['zzzbesideself']);
            assert.strictEqual(errors.length, 1, errors.join('\n'));
            assert.match(errors[0], /Circular reference detected in Bundle/);
            assert.ok(errors[0].includes('b.json -> b.json'), errors[0]);
            assert.ok(!errors[0].includes('b.json -> b.json -> b.json'), errors[0]);
        });
    }
});
