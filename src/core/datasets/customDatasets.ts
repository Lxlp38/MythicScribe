import { URI, Utils } from 'vscode-uri';

import { type AbstractScribeMechanicRegistry, ScribeMechanicHandler } from './ScribeMechanic';
import { type ScribeEnumHandlerImpl } from './ScribeEnum';
import { parseCustomEnum, parseCustomMechanics } from './customDatasetParser';
import { deleteUnusedCopies, readUrlDataset, type UrlDatasetReading } from './customDatasetCopies';
import { type DatasetHost } from './datasetHost';
import { getLogger } from '../log';
import { type CustomDatasetElementType, type CustomDatasetSource } from '../packageData';
import { type CustomDataset, getSettings } from '../settings';
import { datasetName } from './publishedDatasets';
import { type Enum } from './types/Enum';
import { type Mechanic } from './types/Mechanic';

/**
 * The host's `files` read the Custom datasets of paths, and its `fetch` those of links, whose
 * stored copies are in its `storageFolder`.
 */
type CustomDatasetReading = Pick<DatasetHost, 'files'> & UrlDatasetReading;

type MechanicElementType = Exclude<CustomDatasetElementType, 'Bundle' | 'Enum'>;

/** A file of a Custom dataset, read. `source` is its path or link. */
export type CustomDatasetFile =
    | { elementType: 'Enum'; source: string; identifier: string; values: Enum }
    | { elementType: MechanicElementType; source: string; mechanics: Mechanic[] };
type EnumFile = Extract<CustomDatasetFile, { elementType: 'Enum' }>;
type MechanicFile = Exclude<CustomDatasetFile, EnumFile>;

/**
 * The files of the Custom datasets of the settings, in their order, those of a Bundle in its
 * place. A file that cannot be read is left out, and its error goes to the log. Then it deletes
 * the stored copies of links that no load has used for 30 days.
 */
export async function readCustomDatasets(
    reading: CustomDatasetReading
): Promise<CustomDatasetFile[]> {
    const customDatasets = await getSettings().customDatasets();
    const files = await Promise.all(
        customDatasets.map((entry) => readCustomDatasetEntry(reading, entry))
    );
    await deleteUnusedCopies(reading);
    return files.flat();
}

async function readCustomDatasetEntry(
    reading: CustomDatasetReading,
    entry: CustomDataset,
    stack?: string[]
): Promise<CustomDatasetFile[]> {
    getLogger().debug('Reading custom dataset entry:', entry.pathOrUrl);
    if (entry.elementType === 'Bundle') {
        return readBundleDataset(reading, entry, stack);
    }
    const { elementType, pathOrUrl: source } = entry;
    try {
        if (elementType === 'Enum') {
            const identifier = datasetName(source);
            const values = await readCustomDatasetJson(reading, entry, parseCustomEnum);
            return [{ elementType, source, identifier, values }];
        }
        const mechanics = await readCustomDatasetJson(reading, entry, parseCustomMechanics);
        return [{ elementType, source, mechanics }];
    } catch (error) {
        getLogger().error(error, `Couldn't load the custom dataset ${entry.pathOrUrl}`);
        return [];
    }
}

/**
 * What `read` makes of the JSON of a Custom dataset's file. It throws when it cannot read it.
 * The file at a link is downloaded through its stored copy: `read` decides what can be read.
 */
async function readCustomDatasetJson<T>(
    reading: CustomDatasetReading,
    entry: CustomDataset,
    read: (content: unknown) => T
): Promise<T> {
    if (isFileSource(entry.source)) {
        const content = await reading.files.readFile(entry.pathOrUrl);
        if (content === undefined) {
            throw new Error(`There is no file at ${entry.pathOrUrl}`);
        }
        return read(JSON.parse(content));
    }
    return readUrlDataset(reading, entry.pathOrUrl, (text) => read(JSON.parse(text)));
}

/**
 * Adds the Enums of the Custom datasets. Added after the built-in ones, a value of theirs wins
 * over a built-in one. One that cannot be read is left out, and its error goes to the log.
 */
export function addCustomEnums(handler: ScribeEnumHandlerImpl, files: CustomDatasetFile[]) {
    addEach(
        files.filter((file): file is EnumFile => file.elementType === 'Enum'),
        (file) => handler.addEnum(file.identifier, file.source, file.values)
    );
}

const CustomDatasetElementTypeAssociationMap: Record<
    MechanicElementType,
    () => AbstractScribeMechanicRegistry
> = {
    Mechanic: () => ScribeMechanicHandler.registry.mechanic,
    Targeter: () => ScribeMechanicHandler.registry.targeter,
    Condition: () => ScribeMechanicHandler.registry.condition,
    Trigger: () => ScribeMechanicHandler.registry.trigger,
    AIGoal: () => ScribeMechanicHandler.registry.aigoal,
    AITarget: () => ScribeMechanicHandler.registry.aitarget,
    ConsumeEffect: () => ScribeMechanicHandler.registry.consumeeffect,
};

/**
 * Adds the Mechanics of the Custom datasets to the registries in use. Added after the built-in
 * ones, a name of theirs wins over a built-in one, a Shared name too. A file with a Mechanic that cannot be read is
 * left out, and its error goes to the log.
 */
export function addCustomMechanics(files: CustomDatasetFile[]) {
    addEach(
        files.filter((file): file is MechanicFile => file.elementType !== 'Enum'),
        (file) =>
            CustomDatasetElementTypeAssociationMap[file.elementType]().addCustomMechanic(
                ...file.mechanics
            )
    );
}

/** Adds each of these files: one that cannot be added is left out, and its error goes to the log. */
function addEach<T extends CustomDatasetFile>(files: T[], add: (file: T) => void): void {
    for (const file of files) {
        try {
            add(file);
        } catch (error) {
            getLogger().error(error, `Couldn't load the custom dataset ${file.source}`);
        }
    }
}

async function readBundleDataset(
    reading: CustomDatasetReading,
    dataset: CustomDataset,
    stack: string[] = ['MythicScribe']
): Promise<CustomDatasetFile[]> {
    getLogger().debug('Loading bundle dataset:', dataset.pathOrUrl);

    if (stack.includes(dataset.pathOrUrl)) {
        stack.push(dataset.pathOrUrl);
        getLogger().trace('Circular reference detected in Bundle:\n', stack.join(' -> '));
        getLogger().error(
            stack.map((value) => value.split(/[\\/]/).pop()).join(' -> '),
            'Circular reference detected in Bundle:\n'
        );
        return [];
    }
    stack.push(dataset.pathOrUrl);

    try {
        const bundleFolder = Utils.dirname(URI.parse(dataset.pathOrUrl));
        const entries = await readCustomDatasetJson(reading, dataset, bundleEntries);
        const files: CustomDatasetFile[] = [];
        for (const entry of entries) {
            if (isRelativePath(entry.pathOrUrl)) {
                entry.pathOrUrl = Utils.joinPath(bundleFolder, entry.pathOrUrl).toString();
                entry.source = dataset.source;
                getLogger().debug('Resolved relative path:', entry.pathOrUrl);
            }
            files.push(...(await readCustomDatasetEntry(reading, entry, stack)));
        }
        return files;
    } catch (error) {
        getLogger().error(error, `Error loading bundle dataset: ${dataset.pathOrUrl}`);
        return [];
    }
}

/** The entries of a Bundle: a list, or none for `null`. It throws for anything else. */
function bundleEntries(content: unknown): CustomDataset[] {
    if (content === null) {
        return [];
    }
    if (!Array.isArray(content)) {
        throw new Error('A Bundle is a list of Custom datasets');
    }
    return content as CustomDataset[];
}

function isFileSource(source?: CustomDatasetSource) {
    return source === 'File';
}

function isRelativePath(path: string) {
    return path.startsWith('.');
}
