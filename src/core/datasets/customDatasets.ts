import { URI, Utils } from 'vscode-uri';

import { ScribeMechanicHandler } from './ScribeMechanic';
import { type ScribeEnumHandlerImpl } from './ScribeEnum';
import { addComposedEnums } from './composedEnums';
import { type CustomPlaceholderFiles } from './ScribePlaceholder';
import {
    parseCustomEnum,
    parseCustomMechanics,
    readComposedEnumDataset,
    readEnumDataset,
    readFileTypeDataset,
    readMechanicDataset,
    readSchemaDataset,
    readMetaKeywordDataset,
    readPlaceholderDataset,
} from './customDatasetParser';
import {
    deleteUnusedCopies,
    type ReadText,
    readUrlDataset,
    type UnreadPart,
    type UrlDatasetReading,
} from './customDatasetCopies';
import { type DatasetHost } from './datasetHost';
import { getLogger } from '../log';
import { CustomDatasetElementType, CustomDatasetSource } from '../packageData';
import { type CustomDataset, getSettings } from '../settings';
import {
    CONDITION_ACTIONS_DATASET,
    customDatasetKindOf,
    datasetName,
    isObject,
    type MechanicFolderRegistry,
    parseCustomDatasets,
} from './publishedDatasets';
import { type SchemaFile } from './schemaDatasets';
import { type FileType } from '../fileTypes';
import { type ComposedEnum, type Enum } from './types/Enum';
import { type Mechanic } from './types/Mechanic';
import { type SchemaDataset } from './types/Schema';
import { type MetaKeyword, type PlaceholderDataset } from './types/Placeholder';

/**
 * The host's `files` read the Custom datasets of paths, and its `fetch` those of URLs, whose
 * stored copies are in its `storageFolder`.
 */
type CustomDatasetReading = Pick<DatasetHost, 'files'> & UrlDatasetReading;

type MechanicElementType = Exclude<CustomDatasetElementType, 'Bundle' | 'Enum'>;

/**
 * A Dataset of a Custom dataset, read. `source` is the path or URL of its file; `path` is its
 * path in a file of the Dataset shape, and none in a file of the old format, which holds one
 * Dataset.
 */
export type DatasetOfCustom =
    | {
          kind: 'mechanics';
          source: string;
          path?: string;
          registry: MechanicFolderRegistry;
          mechanics: Mechanic[];
      }
    | {
          kind: 'enum';
          source: string;
          path?: string;
          identifier: string;
          values: Enum;
          /** The Minecraft version it is used with alone: none for every version. */
          minecraftVersion?: string;
      }
    | { kind: 'schema'; source: string; path: string; name: string; data: SchemaDataset }
    | { kind: 'file types'; source: string; path: string; fileTypes: Record<string, FileType> }
    | { kind: 'composed enum'; source: string; path: string; name: string; recipe: ComposedEnum }
    | { kind: 'metakeywords'; source: string; path: string; metaKeywords: MetaKeyword[] }
    | {
          kind: 'placeholders';
          source: string;
          path: string;
          plugin: string;
          placeholders: PlaceholderDataset;
      };
type EnumOfCustom = Extract<DatasetOfCustom, { kind: 'enum' }>;
type MechanicsOfCustom = Extract<DatasetOfCustom, { kind: 'mechanics' }>;
type SchemaOfCustom = Extract<DatasetOfCustom, { kind: 'schema' }>;
type FileTypesOfCustom = Extract<DatasetOfCustom, { kind: 'file types' }>;
type ComposedEnumOfCustom = Extract<DatasetOfCustom, { kind: 'composed enum' }>;

/** The registry of the Mechanics of an old-format entry, by its `elementType`. */
const registryOfElementType: Record<MechanicElementType, MechanicFolderRegistry> = {
    Mechanic: 'mechanic',
    Targeter: 'targeter',
    Condition: 'condition',
    Trigger: 'trigger',
    AIGoal: 'aigoal',
    AITarget: 'aitarget',
    ConsumeEffect: 'consumeeffect',
};

/**
 * The Datasets of the Custom datasets of the settings, in their order, those of a Bundle in its
 * place. A file that cannot be read is left out, and its error goes to the log. Then it deletes
 * the stored copies of URLs that no load has used for 30 days.
 */
export async function readCustomDatasets(
    reading: CustomDatasetReading
): Promise<DatasetOfCustom[]> {
    const customDatasets = await getSettings().customDatasets();
    const files = await Promise.all(
        customDatasets.map((entry) => readCustomDatasetEntry(reading, entry))
    );
    await deleteUnusedCopies(reading);
    return files.flat();
}

/**
 * The Datasets of an entry of the settings or of a Bundle. One with an `elementType` but `Bundle`
 * is a file of the old format; one without is read by its content. `stack`: the Bundles that led
 * to it, from the settings: the label `MythicScribe`, then the URI of each Bundle (never equal to the
 * label, which has no scheme).
 */
async function readCustomDatasetEntry(
    reading: CustomDatasetReading,
    entry: CustomDataset,
    stack: string[] = ['MythicScribe']
): Promise<DatasetOfCustom[]> {
    getLogger().debug('Reading custom dataset entry:', entry.pathOrUrl);
    const { elementType, pathOrUrl: source } = entry;
    if (elementType === undefined || elementType === 'Bundle') {
        return readEntryByContent(reading, entry, stack);
    }
    if (elementType === 'Enum') {
        const identifier = datasetName(source);
        return loadEntry(reading, entry, readWhole(parseCustomEnum), (values) => [
            { kind: 'enum', source, identifier, values },
        ]);
    }
    const registry = registryOfElementType[elementType];
    return loadEntry(reading, entry, readWhole(parseCustomMechanics), (mechanics) => [
        { kind: 'mechanics', source, registry, mechanics },
    ]);
}

/**
 * The Datasets of an entry: `read` reads its JSON, and `datasetsOf` makes them of what it read.
 * When either throws, there are none, and the error goes to the log; so does the error of each
 * Dataset that `read` could not read.
 */
async function loadEntry<T>(
    reading: CustomDatasetReading,
    entry: CustomDataset,
    read: (content: unknown) => ReadText<T>,
    datasetsOf: (content: T) => DatasetOfCustom[] | Promise<DatasetOfCustom[]>
): Promise<DatasetOfCustom[]> {
    const source = entry.pathOrUrl;
    try {
        const { content, unread } = await readCustomDatasetJson(reading, entry, read);
        for (const { part, error } of unread) {
            getLogger().error(error, `Couldn't load ${part} of the custom dataset ${source}`);
        }
        return await datasetsOf(content);
    } catch (error) {
        getLogger().error(error, `Couldn't load the custom dataset ${source}`);
        return [];
    }
}

/** A reader that reads its content whole, or throws. */
function readWhole<T>(read: (content: unknown) => T): (content: unknown) => ReadText<T> {
    return (content) => ({ content: read(content), unread: [] });
}

/** What a file without `elementType` holds: a Bundle, or the Datasets of a Custom dataset. */
type EntryContent = { bundle: CustomDataset[] } | { datasets: DatasetOfCustom[] };

/**
 * A Bundle, or a file of the Dataset shape, which an entry without `elementType` can be: a list
 * is a Bundle, an object with `shape` a Custom dataset, with each of its Datasets read. It throws
 * for anything else.
 */
function readContent(source: string, content: unknown): ReadText<EntryContent> {
    if (Array.isArray(content)) {
        return { content: { bundle: bundleEntries(content) }, unread: [] };
    }
    if (typeof content === 'object' && content !== null && 'shape' in content) {
        const { content: datasets, unread } = datasetsOfFile(source, parseCustomDatasets(content));
        return { content: { datasets }, unread };
    }
    throw new Error(
        'It is neither a Bundle (a list) nor a Custom dataset (an object with a shape): a file of the old format needs its elementType'
    );
}

/** The Datasets of a Bundle, or of a file of the Dataset shape. */
async function readEntryByContent(
    reading: CustomDatasetReading,
    entry: CustomDataset,
    stack: string[]
): Promise<DatasetOfCustom[]> {
    const uri = customDatasetUri(entry.pathOrUrl);
    if (stack.includes(uri)) {
        const cycle = [...stack, uri];
        getLogger().trace('Circular reference detected in Bundle:\n', cycle.join(' -> '));
        getLogger().error(
            cycle.map((value) => value.split(/[\\/]/).pop()).join(' -> '),
            'Circular reference detected in Bundle:\n'
        );
        return [];
    }
    const read =
        entry.elementType === 'Bundle'
            ? readWhole((json): EntryContent => ({ bundle: bundleEntries(json) }))
            : (json: unknown) => readContent(entry.pathOrUrl, json);
    return loadEntry(reading, entry, read, (content) => {
        if ('bundle' in content) {
            const inside = [...stack, uri];
            return readBundleEntries(reading, entry, content.bundle, inside);
        }
        return content.datasets;
    });
}

/**
 * The Datasets of a file of the Dataset shape, by the kind of their paths. A Dataset that cannot
 * be read is among the unread parts, at its path; one that the loader leaves out is not, and the
 * log says why.
 */
function datasetsOfFile(
    source: string,
    datasets: Record<string, unknown>
): ReadText<DatasetOfCustom[]> {
    const unread: UnreadPart[] = [];
    const content = Object.entries(datasets).flatMap(([path, dataset]): DatasetOfCustom[] => {
        const kind = customDatasetKindOf(path);
        try {
            switch (kind.kind) {
                case 'mechanics': {
                    const mechanics = readMechanicDataset(dataset);
                    return [
                        { kind: 'mechanics', source, path, registry: kind.registry, mechanics },
                    ];
                }
                case 'enum': {
                    const values = readEnumDataset(dataset);
                    const { minecraftVersion } = kind;
                    const identifier = datasetName(path);
                    return [{ kind: 'enum', source, path, identifier, values, minecraftVersion }];
                }
                case 'schema': {
                    const data = readSchemaDataset(dataset);
                    return [{ kind: 'schema', source, path, name: kind.name, data }];
                }
                case 'file types': {
                    const fileTypes = readFileTypeDataset(dataset);
                    return [{ kind: 'file types', source, path, fileTypes }];
                }
                case 'composed enum': {
                    const recipe = readComposedEnumDataset(dataset);
                    const name = datasetName(path);
                    return [{ kind: 'composed enum', source, path, name, recipe }];
                }
                case 'metakeywords': {
                    const metaKeywords = readMetaKeywordDataset(dataset);
                    return [{ kind: 'metakeywords', source, path, metaKeywords }];
                }
                case 'placeholders': {
                    const placeholders = readPlaceholderDataset(dataset);
                    const { plugin } = kind;
                    return [{ kind: 'placeholders', source, path, plugin, placeholders }];
                }
                case 'left out':
                    getLogger().warn(
                        `The custom dataset ${source} has ${path}, which is left out: ${kind.why}`,
                        { silent: true }
                    );
                    return [];
            }
        } catch (error) {
            unread.push({ part: path, error });
            return [];
        }
    });
    return { content, unread };
}

/**
 * What `read` makes of the JSON of a Custom dataset's file. It throws when it cannot read it.
 * The file at a URL is downloaded through its stored copy: `read` decides what can be read.
 */
async function readCustomDatasetJson<T>(
    reading: CustomDatasetReading,
    entry: CustomDataset,
    read: (content: unknown) => ReadText<T>
): Promise<ReadText<T>> {
    if (isFileSource(entry.source)) {
        const content = await reading.files.readFile(customDatasetUri(entry.pathOrUrl));
        if (content === undefined) {
            throw new Error(`There is no file at ${entry.pathOrUrl}`);
        }
        return read(JSON.parse(content));
    }
    return readUrlDataset(reading, entry.pathOrUrl, (text) => read(JSON.parse(text)));
}

/**
 * Adds the Enums of the Custom datasets, but those of another Minecraft version than
 * `minecraftVersion` (of any version, without one), as for the built-in ones. Added after the
 * built-in ones, a value of theirs wins over a built-in one. One that cannot be read is left out,
 * and its error goes to the log. It gives those it added.
 */
export function addCustomEnums(
    handler: ScribeEnumHandlerImpl,
    files: DatasetOfCustom[],
    minecraftVersion?: string
): EnumOfCustom[] {
    return addEach(
        files.filter(
            (file): file is EnumOfCustom =>
                file.kind === 'enum' &&
                (file.minecraftVersion === undefined || file.minecraftVersion === minecraftVersion)
        ),
        (file) => handler.addEnum(file.identifier, file.source, file.values)
    );
}

/**
 * The condition actions of these Enums of Custom datasets: the values of those at the path of
 * the built-in condition actions.
 */
export function customConditionActions(added: EnumOfCustom[]): Enum {
    const enums = added.filter(({ path }) => path === CONDITION_ACTIONS_DATASET);
    return Object.assign({}, ...enums.map(({ values }) => values)) as Enum;
}

/**
 * Adds the Mechanics of the Custom datasets to the registries in use. Added after the built-in
 * ones, a name of theirs wins over a built-in one, a Shared name too. A file with a Mechanic that
 * cannot be read is left out, and its error goes to the log.
 */
export function addCustomMechanics(files: DatasetOfCustom[]) {
    addEach(
        files.filter((file): file is MechanicsOfCustom => file.kind === 'mechanics'),
        (file) => ScribeMechanicHandler.registry[file.registry].addCustomMechanic(...file.mechanics)
    );
}

/** The Schemas of the Custom datasets, in their order. */
export function customSchemas(files: DatasetOfCustom[]): SchemaFile[] {
    return files
        .filter((file): file is SchemaOfCustom => file.kind === 'schema')
        .map(({ name, data }) => ({ name, data }));
}

/**
 * The File types of the Custom datasets, by key: of two at the same key, the later one, whole.
 */
export function customFileTypes(files: DatasetOfCustom[]): Record<string, FileType> {
    return Object.assign(
        {},
        ...files
            .filter((file): file is FileTypesOfCustom => file.kind === 'file types')
            .map(({ fileTypes }) => fileTypes)
    ) as Record<string, FileType>;
}

/**
 * Adds the Composed Enums of the Custom datasets to the Enums, after the built-in ones: one at the
 * name of a Composed Enum adds its parts after those it has. One that cannot be added is left
 * out, and its error goes to the log.
 */
export function addCustomComposedEnums(
    handler: ScribeEnumHandlerImpl,
    files: DatasetOfCustom[]
): void {
    addEach(
        files.filter((file): file is ComposedEnumOfCustom => file.kind === 'composed enum'),
        ({ name, recipe }) => addComposedEnums(handler, [{ name, recipe }])
    );
}

/**
 * The Placeholder Datasets and the Meta keywords of the Custom datasets, in their order: the
 * placeholders use them after the built-in ones, so that theirs win.
 */
export function customPlaceholders(files: DatasetOfCustom[]): CustomPlaceholderFiles {
    return {
        datasets: files.flatMap((file) =>
            file.kind === 'placeholders'
                ? [{ plugin: file.plugin, dataset: file.placeholders }]
                : []
        ),
        metaKeywords: files.flatMap((file) =>
            file.kind === 'metakeywords' ? file.metaKeywords : []
        ),
    };
}

/**
 * Adds each of these files, and gives those it added: one that cannot be added is left out, and
 * its error goes to the log.
 */
function addEach<T extends DatasetOfCustom>(files: T[], add: (file: T) => void): T[] {
    return files.filter((file) => {
        try {
            add(file);
            return true;
        } catch (error) {
            const where = file.path ? `${file.path} of ` : '';
            getLogger().error(error, `Couldn't load ${where}the custom dataset ${file.source}`);
            return false;
        }
    });
}

/**
 * The Datasets of the entries of a Bundle, in their order. A relative path is relative to the
 * Bundle, and takes its source.
 */
async function readBundleEntries(
    reading: CustomDatasetReading,
    bundle: CustomDataset,
    entries: CustomDataset[],
    stack: string[]
): Promise<DatasetOfCustom[]> {
    getLogger().debug('Loading bundle dataset:', bundle.pathOrUrl);
    const bundleFolder = Utils.dirname(URI.parse(customDatasetUri(bundle.pathOrUrl)));
    const files: DatasetOfCustom[] = [];
    for (const entry of entries) {
        if (isRelativePath(entry.pathOrUrl)) {
            entry.pathOrUrl = Utils.joinPath(bundleFolder, entry.pathOrUrl).toString();
            entry.source = bundle.source;
            getLogger().debug('Resolved relative path:', entry.pathOrUrl);
        }
        files.push(...(await readCustomDatasetEntry(reading, entry, stack)));
    }
    return files;
}

/**
 * The entries of a Bundle: a list, or none for `null`. It throws for anything else, and for an
 * entry that is not as the setting's entries are: an object with its `pathOrUrl`, and a `source`
 * and an `elementType` of the setting's values, if it has them.
 */
function bundleEntries(content: unknown): CustomDataset[] {
    if (content === null) {
        return [];
    }
    if (!Array.isArray(content)) {
        throw new Error('A Bundle is a list of Custom datasets');
    }
    for (const entry of content) {
        if (!isBundleEntry(entry)) {
            throw new Error(
                `The Bundle lists ${JSON.stringify(entry)}, which is no Custom dataset`
            );
        }
    }
    return content as CustomDataset[];
}

function isBundleEntry(entry: unknown): entry is CustomDataset {
    const isOneOf = (values: readonly string[], value: unknown) =>
        value === undefined || values.includes(value as string);
    return (
        isObject(entry) &&
        typeof entry.pathOrUrl === 'string' &&
        isOneOf(CustomDatasetSource, entry.source) &&
        isOneOf(CustomDatasetElementType, entry.elementType)
    );
}

function isFileSource(source?: CustomDatasetSource) {
    return source === 'File';
}

function isRelativePath(path: string) {
    return path.startsWith('.');
}

/** A Windows path from its drive, such as `C:/datasets` or `C:\datasets`. */
const WINDOWS_DRIVE_PATH = /^[a-z]:[\\/]/i;

/**
 * The URI of the `pathOrUrl` of a Custom dataset, on every system: a Windows drive path is a file
 * path, with `\` or `/`, and anything else a URI, a POSIX absolute path among them.
 */
export function customDatasetUri(pathOrUrl: string): string {
    if (WINDOWS_DRIVE_PATH.test(pathOrUrl)) {
        return URI.file(pathOrUrl.replaceAll('\\', '/')).toString();
    }
    return URI.parse(pathOrUrl).toString();
}
