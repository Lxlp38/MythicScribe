// Uses nothing of VS Code: the build scripts read the Published datasets with it too.

/** The shape of the Published datasets that this version of the extension reads. */
const DATASET_SHAPE = 3;

/** The Published datasets file: the Bundled copy is at the root of the extension. */
export const PUBLISHED_DATASETS_FILE = `datasets-v${DATASET_SHAPE}.json`;

/** Where MythicChecker publishes the newest Published datasets. */
export const PUBLISHED_DATASETS_URL = `https://raw.githubusercontent.com/Lxlp38/MythicScribe-Data/published/${PUBLISHED_DATASETS_FILE}`;

/** The lists that the other Datasets go by. */
export const META_DATASETS = {
    /** The Minecraft versions, the newest first. */
    minecraftVersions: 'meta/minecraftversions.json',
    fileTypes: 'meta/filetypes.json',
    /** The Plugins, in the order the old data merges their placeholders in. */
    plugins: 'meta/plugins.json',
} as const;

/** Each Dataset under its path below the Dataset root, `.json` included. */
type DatasetsByPath = Record<string, unknown>;

export interface PublishedDatasets {
    shape: typeof DATASET_SHAPE;
    build: number;
    datasets: DatasetsByPath;
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The Published datasets in this text. It throws, saying why, when the text is not whole, valid
 * JSON of the shape this version reads, with a build number: such a file counts as unreadable.
 */
export function parsePublishedDatasets(text: string): PublishedDatasets {
    const file: unknown = JSON.parse(text);
    if (!isObject(file)) {
        throw new Error('it is not a JSON object');
    }
    if (file.shape !== DATASET_SHAPE) {
        throw new Error(`its shape is ${JSON.stringify(file.shape)}, not ${DATASET_SHAPE}`);
    }
    if (!Number.isInteger(file.build)) {
        throw new Error(`its build number is ${JSON.stringify(file.build)}, not a whole number`);
    }
    if (!isObject(file.datasets)) {
        throw new Error('it has no object of Datasets');
    }
    return file as unknown as PublishedDatasets;
}

/**
 * Orders paths as the folders that MythicChecker writes: by name in each folder, a folder in the
 * place of its name.
 */
function comparePaths(a: string, b: string): number {
    const left = a.split('/');
    const right = b.split('/');
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
        if (left[i] !== right[i]) {
            return left[i] < right[i] ? -1 : 1;
        }
    }
    return left.length - right.length;
}

/**
 * The name of a Dataset, from its path or its link: that of its file, in lower case, without
 * `.json`.
 */
export function datasetName(path: string): string {
    return path
        .split('/')
        .pop()!
        .replace(/\.json$/, '')
        .toLowerCase();
}

/**
 * The built-in Datasets of one Published datasets file. A Dataset that is missing, or of another
 * kind than the reader expects, reads as an empty one.
 */
export class BuiltInDatasets {
    constructor(private readonly datasets: DatasetsByPath = {}) {}

    /** The Dataset at this path, when it is a list, such as the Mechanics of a Plugin. */
    list<T>(path: string): T[] {
        const dataset = this.datasets[path];
        return Array.isArray(dataset) ? dataset : [];
    }

    /** The Dataset at this path, when it is one object, such as an Enum or a Schema. */
    object<T extends object>(path: string): T {
        const dataset = this.datasets[path];
        return (isObject(dataset) ? dataset : {}) as T;
    }

    /** The paths of the Datasets in this folder and the folders below it, in order. */
    pathsIn(folder: string): string[] {
        return Object.keys(this.datasets)
            .filter((path) => path.startsWith(`${folder}/`))
            .sort(comparePaths);
    }
}
