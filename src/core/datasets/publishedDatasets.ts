// Uses nothing of VS Code: the build scripts read the Published datasets with it too.

/** The shape of the Published datasets that this version of the extension reads. */
const DATASET_SHAPE = 3;

/** The Published datasets file: the Bundled copy is at the root of the extension. */
export const PUBLISHED_DATASETS_FILE = `datasets-v${DATASET_SHAPE}.json`;

/** The Dataset shape: the JSON Schema of the Published datasets, which MythicChecker writes here. */
export const DATASET_SHAPE_FILE = `datasets-v${DATASET_SHAPE}.shape.json`;

/** Where MythicChecker publishes the newest Published datasets. */
export const PUBLISHED_DATASETS_URL = `https://raw.githubusercontent.com/MythicScribe/MythicScribe-Data/published/${PUBLISHED_DATASETS_FILE}`;

/**
 * The same file through jsDelivr, asked when raw fails: jsDelivr keeps a branch for up to 12 hours,
 * so its copy can be older.
 */
export const PUBLISHED_DATASETS_FALLBACK_URL = `https://cdn.jsdelivr.net/gh/MythicScribe/MythicScribe-Data@published/${PUBLISHED_DATASETS_FILE}`;

// The layout of the Published datasets: MythicChecker owns it (its ADR 0004). Every folder and
// path of it that the extension reads is named here, and nowhere else.

/** The lists that the other Datasets go by. */
export const META_DATASETS = {
    /** The Minecraft versions, the newest first. */
    minecraftVersions: 'meta/minecraftversions.json',
    fileTypes: 'meta/filetypes.json',
    /** The Plugins, in the order the old data merges their placeholders in. */
    plugins: 'meta/plugins.json',
} as const;

/** The folder of the Mechanics of each registry that has its own. */
export const MECHANIC_FOLDERS = {
    mechanic: 'mechanics',
    auracomponent: 'auracomponents',
    targeter: 'targeters',
    condition: 'conditions',
    trigger: 'triggers',
    aitarget: 'aitargets',
    aigoal: 'aigoals',
    consumeeffect: 'consumeeffects',
} as const;

/** The folder of the Schemas: the name of a Schema is its path below it. */
export const SCHEMAS_FOLDER = 'schemas';

/** The folder of the Placeholder Datasets, one per Plugin, and of the meta keywords. */
export const PLACEHOLDERS_FOLDER = 'placeholders';
export const META_KEYWORDS_DATASET = `${PLACEHOLDERS_FOLDER}/metakeywords.json`;

/** The folder of the Enums that are the same in every Minecraft version. */
export const VERSIONLESS_ENUMS_FOLDER = 'mythic';
export const CONDITION_ACTIONS_DATASET = `${VERSIONLESS_ENUMS_FOLDER}/conditionaction.json`;

/** The folder of the Composed Enums: what each is made of, under its name. */
export const COMPOSED_ENUMS_FOLDER = 'composed';

/** The folder of the Enums of one Minecraft version. */
export function versionEnumsFolder(minecraftVersion: string): string {
    return `versions/${minecraftVersion}`;
}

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
