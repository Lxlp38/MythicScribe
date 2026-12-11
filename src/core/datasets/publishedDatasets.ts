// Uses nothing of VS Code: the build scripts read the Published datasets with it too.

/**
 * The shape of the Published datasets, and of the Custom datasets, that this version of the
 * extension reads. A new shape comes with the converter of Custom datasets from the one before,
 * in {@link CUSTOM_DATASET_CONVERTERS}.
 */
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

/** The name of the Schema at a path below the folder of the Schemas: the path below it. */
export function schemaName(path: string): string {
    return path.slice(SCHEMAS_FOLDER.length + 1).replace(/\.json$/, '');
}

/** The folder of the Placeholder Datasets, one per Plugin, and of the meta keywords. */
export const PLACEHOLDERS_FOLDER = 'placeholders';
export const META_KEYWORDS_DATASET = `${PLACEHOLDERS_FOLDER}/metakeywords.json`;

/** The folder of the Enums that are the same in every Minecraft version. */
export const VERSIONLESS_ENUMS_FOLDER = 'mythic';
export const CONDITION_ACTIONS_DATASET = `${VERSIONLESS_ENUMS_FOLDER}/conditionaction.json`;

/** The folder of the Composed Enums: what each is made of, under its name. */
export const COMPOSED_ENUMS_FOLDER = 'composed';

/** The folder of the folders of the Enums of each Minecraft version. */
const VERSIONS_FOLDER = 'versions';

/** The folder of the Enums of one Minecraft version. */
export function versionEnumsFolder(minecraftVersion: string): string {
    return `${VERSIONS_FOLDER}/${minecraftVersion}`;
}

/** The folder of the lists that the other Datasets go by. */
const META_FOLDER = 'meta';

/** A registry that has its own folder of Mechanics. */
export type MechanicFolderRegistry = keyof typeof MECHANIC_FOLDERS;

/**
 * What the Dataset at a path of a Custom dataset is, as `$defs.DatasetsByPath` of the Dataset
 * shape maps it: the Mechanics of a registry, a Schema, the File types, a Composed Enum, an Enum
 * (of one Minecraft version, or of all), the Meta keywords, the Placeholders of a Plugin, or a
 * Dataset that the loader leaves out, saying why.
 */
export type CustomDatasetKind =
    | { kind: 'mechanics'; registry: MechanicFolderRegistry }
    | { kind: 'schema'; name: string }
    | { kind: 'file types' }
    | { kind: 'composed enum' }
    | { kind: 'enum'; minecraftVersion?: string }
    | { kind: 'metakeywords' }
    | { kind: 'placeholders'; plugin: string }
    | { kind: 'left out'; why: string };

/** The kind of a path, when the path is one of those the rule knows. */
type KindRule = (path: string) => CustomDatasetKind | undefined;

/** The rule of a path or of the paths of a folder: that kind there, nothing elsewhere. */
function at(pathOrFolder: string, kind: CustomDatasetKind): KindRule {
    return (path) =>
        path === pathOrFolder || path.startsWith(`${pathOrFolder}/`) ? kind : undefined;
}

/** The Mechanics of a registry are in its folder, one file per Plugin, with no folder below. */
const mechanicsRule: KindRule = (path) => {
    const [folder, file, ...below] = path.split('/');
    const registry = (Object.keys(MECHANIC_FOLDERS) as MechanicFolderRegistry[]).find(
        (key) => MECHANIC_FOLDERS[key] === folder
    );
    return registry && file && below.length === 0 ? { kind: 'mechanics', registry } : undefined;
};

/** The Enums of one Minecraft version are below its folder, Sounds included. */
const versionEnumRule: KindRule = (path) => {
    const [folder, minecraftVersion, ...below] = path.split('/');
    return folder === VERSIONS_FOLDER && minecraftVersion && below.length > 0
        ? { kind: 'enum', minecraftVersion }
        : undefined;
};

/** A Schema is below the folder of the Schemas. */
const schemaRule: KindRule = (path) =>
    path.startsWith(`${SCHEMAS_FOLDER}/`) ? { kind: 'schema', name: schemaName(path) } : undefined;

/** A Composed Enum is in its folder, with no folder below. */
const composedEnumRule: KindRule = (path) => {
    const [folder, file, ...below] = path.split('/');
    return folder === COMPOSED_ENUMS_FOLDER && file && below.length === 0
        ? { kind: 'composed enum' }
        : undefined;
};

/**
 * The kinds of the paths of a Custom dataset, the first that knows a path deciding. A new kind is
 * a rule here, and the reading of what it gives in `customDatasets.ts`.
 */
const CUSTOM_DATASET_KINDS: KindRule[] = [
    mechanicsRule,
    at(VERSIONLESS_ENUMS_FOLDER, { kind: 'enum' }),
    versionEnumRule,

    at(META_DATASETS.fileTypes, { kind: 'file types' }),
    schemaRule,
    composedEnumRule,
    at(`${META_FOLDER}/keyaliases.json`, {
        kind: 'left out',
        why: 'nothing reads it: each option of a Schema lists its own aliases',
    }),
    at(`${META_FOLDER}/triggertypes.json`, {
        kind: 'left out',
        why: "nothing reads it: the trigger types are the triggers of the Schemas' options, which a Trigger implements",
    }),

    at(META_FOLDER, {
        kind: 'left out',
        why: 'a Custom dataset cannot add to the lists of meta/',
    }),

    at(META_KEYWORDS_DATASET, { kind: 'metakeywords' }),
    placeholdersRule,
];

/** What the Dataset at this path of a Custom dataset is: left out at a path of no kind. */
export function customDatasetKindOf(path: string): CustomDatasetKind {
    for (const rule of CUSTOM_DATASET_KINDS) {
        const kind = rule(path);
        if (kind) {
            return kind;
        }
    }
    return { kind: 'left out', why: 'no kind of Dataset is at this path' };
}

/** The Placeholders of a Plugin are in a file of the folder, with no folder below. */
function placeholdersRule(path: string): CustomDatasetKind | undefined {
    const [folder, file, ...below] = path.split('/');
    return folder === PLACEHOLDERS_FOLDER && file && below.length === 0
        ? { kind: 'placeholders', plugin: placeholdersPlugin(path) }
        : undefined;
}

/**
 * The Plugin of a Placeholder Dataset: the name of its file as written, `MythicMobs`, as
 * `MythicScribe.enabledPlugins` names it, where {@link datasetName} gives `mythicmobs`.
 */
export function placeholdersPlugin(path: string): string {
    return path
        .split('/')
        .pop()!
        .replace(/\.json$/, '');
}

/** Each Dataset under its path below the Dataset root, `.json` included. */
type DatasetsByPath = Record<string, unknown>;

export interface PublishedDatasets {
    shape: typeof DATASET_SHAPE;
    build: number;
    datasets: DatasetsByPath;
}

/** Whether a value of JSON is an object, and not `null` or a list. */
export function isObject(value: unknown): value is Record<string, unknown> {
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
 * The converters of Custom datasets of an older shape, by the shape each reads: it gives the
 * Datasets in the next shape. A Custom dataset of the shape before {@link DATASET_SHAPE} is read
 * through them; an older one is left out. None at shape 3: the change that takes shape 4 adds the
 * converter from shape 3 here, as the note of 2026-12-10 under MythicChecker's ADR 0004 says.
 */
const CUSTOM_DATASET_CONVERTERS: Partial<
    Record<number, (datasets: DatasetsByPath) => DatasetsByPath>
> = {};

/**
 * The Datasets of a Custom dataset file, `{ "shape": 3, "datasets": { … } }`, in the shape this
 * version reads: a file of the shape before is converted. It throws, saying why, for a file of
 * another shape, or without an object of Datasets.
 */
export function parseCustomDatasets(file: unknown): DatasetsByPath {
    if (!isObject(file)) {
        throw new Error('it is not a JSON object');
    }
    if (!isObject(file.datasets)) {
        throw new Error('it has no object of Datasets');
    }
    if (file.shape === DATASET_SHAPE) {
        return file.datasets;
    }
    const convert =
        file.shape === DATASET_SHAPE - 1 ? CUSTOM_DATASET_CONVERTERS[DATASET_SHAPE - 1] : undefined;
    if (!convert) {
        throw new Error(`its shape is ${JSON.stringify(file.shape)}, not ${DATASET_SHAPE}`);
    }
    return convert(file.datasets);
}

/**
 * A new Custom dataset, as "Add Custom Dataset" starts one: of this shape, with one example
 * Mechanic whose empty fields are written out, so that the author sees each field to fill in.
 */
export function startedCustomDataset(): { shape: number; datasets: DatasetsByPath } {
    return {
        shape: DATASET_SHAPE,
        datasets: {
            [`${MECHANIC_FOLDERS.mechanic}/MyPlugin.json`]: [
                {
                    plugin: 'MyPlugin',
                    class: 'MyMechanic',
                    name: ['mymechanic'],
                    description: null,
                    link: '',
                    attributes: [],
                },
            ],
        },
    };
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
