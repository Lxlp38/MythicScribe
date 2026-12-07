import * as vscode from 'vscode';

import { setFileTypes } from '../fileType';
import { type FileType } from '../fileTypes';
import { getMinecraftVersion } from '../providers/configProvider';
import { getLogger } from '../providers/loggerProvider';
import { timeCounter } from '../utils/timeUtils';
import { readConditionActions, setConditionActions } from './conditionActions';
import {
    addCustomEnums,
    addCustomMechanics,
    type CustomDatasetFile,
    readCustomDatasets,
} from './customDatasets';
import { LOCAL_ENUMS_FOLDER } from './enumSources';
import {
    BuiltInDatasets,
    datasetName,
    parsePublishedDatasets,
    PUBLISHED_DATASETS_FILE,
} from './publishedDatasets';
import { ScribeEnumHandlerImpl, setScribeEnumHandler } from './ScribeEnum';
import { ScribeMechanicHandler } from './ScribeMechanic';
import { type PlaceholderFiles, readPlaceholders, setPlaceholders } from './ScribePlaceholder';
import {
    readKeyAliases,
    readSchemaDatasets,
    type SchemaFile,
    setKeyAliases,
    setSchemaDatasets,
} from './schemaDatasets';
import { addScriptedEnums } from './ScriptedEnums';
import { type Enum } from './types/Enum';
import { type Mechanic } from './types/Mechanic';

type RegistryKey = keyof typeof ScribeMechanicHandler.registry;

/** The files of a whole set of Datasets, read: nothing of them is in use yet. */
interface DatasetFiles {
    enums: { identifier: string; path: string; values: Enum }[];
    mechanics: { registry: RegistryKey; path: string; mechanics: Mechanic[] }[];
    custom: CustomDatasetFile[];
    schemas: SchemaFile[];
    keyAliases: Record<string, string[]>;
    conditionActions: Enum;
    placeholders: PlaceholderFiles;
    fileTypes: Record<string, FileType>;
}

let latestLoad = 0;
let markLoaded: () => void;
const loaded = new Promise<void>((resolve) => (markLoaded = resolve));

/** Settles once the first set of Datasets is in use: the one signal that the Datasets are ready. */
export function whenDatasetsLoaded(): Promise<void> {
    return loaded;
}

/**
 * Reads a whole new set of Datasets, the built-in ones and the Custom datasets, then puts it in
 * use at once, in place of the old one: until then the old set stays in use, and nothing of it
 * stays after. It is false when a later load started meanwhile, whose set is put in use instead.
 */
export async function loadDatasetSet(context: vscode.ExtensionContext): Promise<boolean> {
    const load = ++latestLoad;
    const time = timeCounter();
    const files = await readDatasetFiles(context);
    if (load !== latestLoad) {
        getLogger().debug('A later load of the Datasets replaces this one');
        return false;
    }
    useDatasets(files);
    getLogger().debug('Loaded the Datasets in', time.stop());
    markLoaded();
    return true;
}

async function readDatasetFiles(context: vscode.ExtensionContext): Promise<DatasetFiles> {
    const [datasets, custom] = await Promise.all([
        readBundledCopy(context.extensionUri),
        readCustomDatasets(),
    ]);
    const versions = datasets.list<string>('meta/minecraftversions.json');
    return {
        enums: readEnums(datasets, getMinecraftVersion(versions)),
        mechanics: readMechanics(datasets),
        custom,
        schemas: readSchemaDatasets(datasets),
        keyAliases: readKeyAliases(datasets),
        conditionActions: readConditionActions(datasets),
        placeholders: readPlaceholders(datasets),
        fileTypes: datasets.object('meta/filetypes.json'),
    };
}

/** The Bundled copy of the Published datasets: no Datasets when it cannot be read. */
async function readBundledCopy(extensionUri: vscode.Uri): Promise<BuiltInDatasets> {
    const uri = vscode.Uri.joinPath(extensionUri, PUBLISHED_DATASETS_FILE);
    try {
        const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
        return new BuiltInDatasets(parsePublishedDatasets(text).datasets);
    } catch (error) {
        getLogger().error(error, `Couldn't read the Datasets of ${uri.toString()}`);
        return new BuiltInDatasets();
    }
}

/** The Enums: those of every Minecraft version, then those of this one. */
function readEnums(
    datasets: BuiltInDatasets,
    minecraftVersion: string | undefined
): DatasetFiles['enums'] {
    const versionPaths = minecraftVersion ? datasets.pathsIn(`versions/${minecraftVersion}`) : [];
    return [...datasets.pathsIn(LOCAL_ENUMS_FOLDER), ...versionPaths].map((path) => ({
        identifier: datasetName(path),
        path,
        values: datasets.object<Enum>(path),
    }));
}

function readMechanics(datasets: BuiltInDatasets): DatasetFiles['mechanics'] {
    return Object.entries(ScribeMechanicHandler.registry).flatMap(([key, registry]) =>
        (registry.folder ? datasets.pathsIn(registry.folder) : []).map((path) => ({
            registry: key as RegistryKey,
            path,
            mechanics: datasets.list<Mechanic>(path),
        }))
    );
}

/**
 * Puts a set of Datasets in use, in one go, so that no one sees it half made: the Enums first,
 * as the Mechanics, the Schemas and the placeholders use them, then the Mechanics, then the rest,
 * the file types last, as they use the Schemas.
 * The Custom datasets come after the built-in ones, so that theirs win.
 */
function useDatasets(files: DatasetFiles): void {
    const enums = new ScribeEnumHandlerImpl();
    for (const { identifier, path, values } of files.enums) {
        try {
            enums.addEnum(identifier, path, values);
        } catch (error) {
            getLogger().error(error, `Couldn't load the Enum ${identifier} from ${path}`);
        }
    }
    enums.initializeScriptedEnums();
    addScriptedEnums(enums, ScribeMechanicHandler);
    addCustomEnums(enums, files.custom);
    setScribeEnumHandler(enums);

    ScribeMechanicHandler.replaceRegistries();
    for (const { registry, path, mechanics } of files.mechanics) {
        try {
            ScribeMechanicHandler.registry[registry].addMechanic(...mechanics);
        } catch (error) {
            getLogger().error(error, `Failed to load the ${registry} dataset ${path}`);
        }
    }
    addCustomMechanics(files.custom);
    ScribeMechanicHandler.finalize();

    setSchemaDatasets(files.schemas);
    setKeyAliases(files.keyAliases);
    setConditionActions(files.conditionActions);
    try {
        setPlaceholders(files.placeholders);
    } catch (error) {
        getLogger().error(error, 'Error while loading placeholders');
    }
    setFileTypes(files.fileTypes);
}
