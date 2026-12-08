import * as fs from 'fs/promises';

import { URI } from 'vscode-uri';

import { type CoreFileSystem, type DatasetHost } from '../../src/core/datasets/datasetHost';
import { checkoutRoot } from './shippedDatasets';

const fsPath = (uri: string) => URI.parse(uri).fsPath;

/** Undefined when the error says that the file is not there: else it throws it again. */
function unlessNotThere(error: unknown): undefined {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
    }
    return undefined;
}

/** The files of this machine, through Node's `fs`. */
const nodeFiles: CoreFileSystem = {
    readFile: (file) => fs.readFile(fsPath(file), 'utf8').catch(unlessNotThere),
    writeFile: (file, text) => fs.writeFile(fsPath(file), text),
    async createDirectory(folder) {
        await fs.mkdir(fsPath(folder), { recursive: true });
    },
    rename: (from, to) => fs.rename(fsPath(from), fsPath(to)),
    delete: (file) => fs.rm(fsPath(file), { recursive: true, force: true }),
    async readDirectory(folder) {
        return (await fs.readdir(fsPath(folder)).catch(unlessNotThere)) ?? [];
    },
    async modified(file) {
        return (await fs.stat(fsPath(file)).catch(unlessNotThere))?.mtimeMs;
    },
};

/**
 * A Dataset host in Test mode, as the VS Code test run's: the Bundled copy of this checkout, and
 * the Downloaded copy in `storage`, a folder on disk.
 */
export function nodeDatasetHost(storage: string): DatasetHost {
    const kept = new Map<string, unknown>();
    return {
        bundledFolder: URI.file(checkoutRoot()).toString(),
        storageFolder: URI.file(storage).toString(),
        kept: {
            get: <T>(key: string) => kept.get(key) as T | undefined,
            update: async (key, value) => {
                kept.set(key, value);
            },
        },
        testMode: true,
        runtime: 'desktop',
        files: nodeFiles,
        fetch: (input, init) => fetch(input, init),
    };
}
