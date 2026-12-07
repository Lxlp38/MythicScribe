import * as vscode from 'vscode';

import { setFileTypes } from '../fileType';
import { type FileType } from '../fileTypes';
import { getMinecraftVersion } from '../providers/configProvider';
import { getLogger } from '../providers/loggerProvider';
import { timeCounter } from '../utils/timeUtils';
import { atlasDataNode } from './AtlasNode';
import { readConditionActions, setConditionActions } from './conditionActions';
import {
    addCustomEnums,
    addCustomMechanics,
    type CustomDatasetFile,
    readCustomDatasets,
} from './customDatasets';
import { localEnums } from './enumSources';
import { ScribeCloneableFile } from './ScribeCloneableFile';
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
import { AtlasFileNodeImpl } from './types/AtlasNode';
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
    const [
        enums,
        mechanics,
        custom,
        schemas,
        keyAliases,
        conditionActions,
        placeholders,
        fileTypes,
    ] = await Promise.all([
        readMinecraftVersions(context).then((versions) =>
            readEnums(context, getMinecraftVersion(versions))
        ),
        readMechanics(context),
        readCustomDatasets(),
        readSchemaDatasets(context),
        readKeyAliases(context),
        readConditionActions(context),
        readPlaceholders(context),
        readFileTypes(context),
    ]);
    return {
        enums,
        mechanics,
        custom,
        schemas,
        keyAliases,
        conditionActions,
        placeholders,
        fileTypes,
    };
}

/** The file of `meta` that the Datasets have under this name, if they have it. */
function getMetaFile(name: string): AtlasFileNodeImpl | undefined {
    const file = atlasDataNode.getNode(`meta/${name}`);
    return file instanceof AtlasFileNodeImpl ? file : undefined;
}

/** The Minecraft versions that the Datasets have, newest first. */
async function readMinecraftVersions(context: vscode.ExtensionContext): Promise<string[]> {
    const file = getMetaFile('minecraftversions.json');
    return file ? new ScribeCloneableFile<string>(context, file).get() : [];
}

async function readFileTypes(context: vscode.ExtensionContext): Promise<DatasetFiles['fileTypes']> {
    const file = getMetaFile('filetypes.json');
    return file ? new ScribeCloneableFile<Record<string, FileType>>(context, file).getObject() : {};
}

/** The Enums: those of every Minecraft version, then those of this one. */
function readEnums(
    context: vscode.ExtensionContext,
    minecraftVersion: string | undefined
): Promise<DatasetFiles['enums']> {
    const version =
        minecraftVersion && atlasDataNode.getNode('versions')?.getNode(minecraftVersion);
    const versionFiles = version ? version.getFiles() : [];
    return Promise.all(
        [...localEnums, ...versionFiles].map(async (file) => ({
            identifier: file.identifier,
            path: file.path,
            values: await new ScribeCloneableFile<Enum>(context, file).getObject(),
        }))
    );
}

function readMechanics(context: vscode.ExtensionContext): Promise<DatasetFiles['mechanics']> {
    const files = Object.entries(ScribeMechanicHandler.registry).flatMap(([key, registry]) => {
        const node = registry.folder ? atlasDataNode.getNode(registry.folder) : undefined;
        return (node?.getFiles() ?? []).map((file): [RegistryKey, AtlasFileNodeImpl] => [
            key as RegistryKey,
            file,
        ]);
    });
    return Promise.all(
        files.map(async ([registry, file]) => ({
            registry,
            path: file.path,
            mechanics: await new ScribeCloneableFile<Mechanic>(context, file).get(),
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
