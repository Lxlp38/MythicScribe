import { setFileTypes } from '../fileType';
import { type FileType } from '../fileTypes';
import { getLogger } from '../log';
import { getSettings } from '../settings';
import { timeCounter } from '../utils/timeUtils';
import { addComposedEnums, type ComposedEnumFile, readComposedEnums } from './composedEnums';
import { readConditionActions, setConditionActions } from './conditionActions';
import {
    addCustomComposedEnums,
    addCustomEnums,
    addCustomMechanics,
    customConditionActions,
    type CustomDatasetFile,
    customFileTypes,
    customSchemas,
    customPlaceholders,
    readCustomDatasets,
} from './customDatasets';
import { versionEnumPaths, versionlessEnumPaths } from './enumSources';
import { readPublishedDatasets } from './datasetCopies';
import { type DatasetHost } from './datasetHost';
import {
    BuiltInDatasets,
    datasetName,
    META_DATASETS,
    type PublishedDatasets,
} from './publishedDatasets';
import { ScribeEnumHandlerImpl, setScribeEnumHandler } from './ScribeEnum';
import { ScribeMechanicHandler } from './ScribeMechanic';
import { type PlaceholderFiles, readPlaceholders, setPlaceholders } from './ScribePlaceholder';
import {
    readSchemaDatasets,
    type SchemaFile,
    setSchemaDatasets,
    withCustomSchemas,
} from './schemaDatasets';
import { type Enum } from './types/Enum';
import { type Mechanic } from './types/Mechanic';

type RegistryKey = keyof typeof ScribeMechanicHandler.registry;

/** The files of the built-in Datasets, read from one Published datasets file. */
interface BuiltInFiles {
    /** The build number of the Published datasets: none when they cannot be read. */
    build: number | undefined;
    /** The Minecraft version whose Enums are in use, of those the Published datasets have. */
    minecraftVersion: string | undefined;
    enums: { identifier: string; path: string; values: Enum }[];
    composedEnums: ComposedEnumFile[];
    mechanics: { registry: RegistryKey; path: string; mechanics: Mechanic[] }[];
    schemas: SchemaFile[];
    conditionActions: Enum;
    placeholders: PlaceholderFiles;
    fileTypes: Record<string, FileType>;
}

/** The files of a whole set of Datasets, read: nothing of them is in use yet. */
interface DatasetFiles {
    builtIn: BuiltInFiles;
    custom: CustomDatasetFile[];
}

let latestLoad = 0;
/** The files of the set of Datasets in use: none before the first set is. */
let inUse: DatasetFiles | undefined;
let markLoaded: () => void;
const loaded = new Promise<void>((resolve) => (markLoaded = resolve));
/** What runs each time a set of Datasets is put in use. */
const putInUseListeners = new Set<() => void>();

/**
 * Calls `listener` each time a set of Datasets is put in use, once it is: the store reads its
 * documents again. It gives what stops it.
 */
export function onDidPutInUse(listener: () => void): () => void {
    putInUseListeners.add(listener);
    return () => putInUseListeners.delete(listener);
}

/** Settles once the first set of Datasets is in use: the one signal that the Datasets are ready. */
export function whenDatasetsLoaded(): Promise<void> {
    return loaded;
}

/** The build number of the Published datasets in use: none when they could not be read. */
export function builtInBuild(): number | undefined {
    return inUse?.builtIn.build;
}

/**
 * Reads a whole new set of Datasets, the built-in ones and the Custom datasets, then puts it in
 * use at once, in place of the old one, and tells the {@link onDidPutInUse} listeners: the
 * documents are not scanned again. Until then the old set stays in use, and nothing of it stays
 * after. It is false when a later load started meanwhile, whose set is put in use instead.
 * When no Published datasets can be read, the built-in Datasets in use stay, with the new Custom
 * datasets: broken data never replaces working data.
 * The host gives the copies of the Published datasets, and reads the files of the Custom datasets.
 */
export async function readAndUseDatasets(host: DatasetHost): Promise<boolean> {
    const load = ++latestLoad;
    const time = timeCounter();
    const files = await readDatasetFiles(host);
    if (load !== latestLoad) {
        getLogger().debug('A later load of the Datasets replaces this one');
        return false;
    }
    useDatasets(files);
    // The bench, scripts/bench/scan.ts, parses this line.
    getLogger().debug('Loaded the Datasets in', time.stop());
    for (const listener of putInUseListeners) {
        try {
            listener();
        } catch (error) {
            getLogger().error(error, 'Error after a new set of Datasets was put in use');
        }
    }
    markLoaded();
    return true;
}

async function readDatasetFiles(host: DatasetHost): Promise<DatasetFiles> {
    const [published, custom] = await Promise.all([
        readPublishedDatasets(host),
        readCustomDatasets(host),
    ]);
    if (!published && inUse) {
        getLogger().warn('No Published datasets could be read: the built-in Datasets in use stay');
        return { builtIn: inUse.builtIn, custom };
    }
    return { builtIn: readBuiltInFiles(published), custom };
}

/** The built-in Datasets of these Published datasets: empty ones when there are none. */
function readBuiltInFiles(published: PublishedDatasets | undefined): BuiltInFiles {
    const datasets = new BuiltInDatasets(published?.datasets);
    const versions = datasets.list<string>(META_DATASETS.minecraftVersions);
    const minecraftVersion = getSettings().minecraftVersion(versions);
    return {
        build: published?.build,
        minecraftVersion,
        enums: readEnums(datasets, minecraftVersion),
        composedEnums: readComposedEnums(datasets),
        mechanics: readMechanics(datasets),
        schemas: readSchemaDatasets(datasets),
        conditionActions: readConditionActions(datasets),
        placeholders: readPlaceholders(datasets),
        fileTypes: datasets.object(META_DATASETS.fileTypes),
    };
}

/** The Enums: those of every Minecraft version, then those of this one. */
function readEnums(
    datasets: BuiltInDatasets,
    minecraftVersion: string | undefined
): BuiltInFiles['enums'] {
    return [...versionlessEnumPaths(datasets), ...versionEnumPaths(datasets, minecraftVersion)].map(
        (path) => ({
            identifier: datasetName(path),
            path,
            values: datasets.object<Enum>(path),
        })
    );
}

function readMechanics(datasets: BuiltInDatasets): BuiltInFiles['mechanics'] {
    return Object.entries(ScribeMechanicHandler.registry).flatMap(([key, registry]) =>
        (registry.folder ? datasets.pathsIn(registry.folder) : []).map((path) => ({
            registry: key as RegistryKey,
            path,
            mechanics: datasets.list<Mechanic>(path),
        }))
    );
}

/**
 * Puts a new set of Datasets in use, in one step, as nothing else runs meanwhile. If an error
 * stops it halfway, it logs the error and puts back the set in use before, or empty built-in
 * Datasets when there was none: no one sees a set made of parts of both.
 */
function useDatasets(files: DatasetFiles): void {
    try {
        putInUse(files);
        inUse = files;
    } catch (error) {
        getLogger().error(error, "Couldn't load the new Datasets: the ones in use before stay");
        putInUse(inUse ?? { builtIn: readBuiltInFiles(undefined), custom: [] });
    }
}

/**
 * Builds a set of Datasets into new objects and puts it in use: the Enums first, as the
 * Mechanics, the Schemas and the placeholders use them, then the Mechanics, then the rest, the
 * file types last, as they use the Schemas.
 * The Custom datasets come after the built-in ones, so that theirs win.
 */
function putInUse({ builtIn, custom }: DatasetFiles): void {
    const enums = new ScribeEnumHandlerImpl();
    for (const { identifier, path, values } of builtIn.enums) {
        try {
            enums.addEnum(identifier, path, values);
        } catch (error) {
            getLogger().error(error, `Couldn't load the Enum ${identifier} from ${path}`);
        }
    }
    enums.initializeFormatEnums();
    addComposedEnums(enums, builtIn.composedEnums);
    // Before the Custom Enums: one at the name of a new Composed Enum joins it as a part.
    addCustomComposedEnums(enums, custom);
    const customEnums = addCustomEnums(enums, custom, builtIn.minecraftVersion);
    setScribeEnumHandler(enums);

    ScribeMechanicHandler.replaceRegistries();
    for (const { registry, path, mechanics } of builtIn.mechanics) {
        try {
            ScribeMechanicHandler.registry[registry].addMechanic(...mechanics);
        } catch (error) {
            getLogger().error(error, `Failed to load the ${registry} dataset ${path}`);
        }
    }
    addCustomMechanics(custom);
    ScribeMechanicHandler.finalize();

    setSchemaDatasets(withCustomSchemas(builtIn.schemas, customSchemas(custom)));
    setConditionActions({ ...builtIn.conditionActions, ...customConditionActions(customEnums) });
    try {
        setPlaceholders(builtIn.placeholders, customPlaceholders(custom));
    } catch (error) {
        getLogger().error(error, 'Error while loading placeholders');
    }
    setFileTypes({ ...builtIn.fileTypes, ...customFileTypes(custom) });
}
