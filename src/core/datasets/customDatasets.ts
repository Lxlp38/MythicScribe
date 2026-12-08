import { URI, Utils } from 'vscode-uri';

import { type AbstractScribeMechanicRegistry, ScribeMechanicHandler } from './ScribeMechanic';
import { type ScribeEnumHandlerImpl } from './ScribeEnum';
import { parseCustomEnum, parseCustomMechanics } from './customDatasetParser';
import { type DatasetHost } from './datasetHost';
import { getLogger } from '../log';
import { type CustomDatasetElementType, type CustomDatasetSource } from '../packageData';
import { type CustomDataset, getSettings } from '../settings';
import { datasetName } from './publishedDatasets';
import { type Enum } from './types/Enum';
import { type Mechanic } from './types/Mechanic';

/** What reading the Custom datasets needs: the files of the files, and fetch for the links. */
type CustomDatasetReading = Pick<DatasetHost, 'files' | 'fetch'>;

type MechanicElementType = Exclude<CustomDatasetElementType, 'Bundle' | 'Enum'>;

/** A file of a Custom dataset, read. `source` is its path or link. */
export type CustomDatasetFile =
    | { elementType: 'Enum'; source: string; identifier: string; values: Enum }
    | { elementType: MechanicElementType; source: string; mechanics: Mechanic[] };
type EnumFile = Extract<CustomDatasetFile, { elementType: 'Enum' }>;
type MechanicFile = Exclude<CustomDatasetFile, EnumFile>;

/**
 * The files of the Custom datasets of the settings, in their order, those of a Bundle in its
 * place. A file that cannot be read is left out, and its error goes to the log.
 */
export async function readCustomDatasets(
    reading: CustomDatasetReading
): Promise<CustomDatasetFile[]> {
    const customDatasets = await getSettings().customDatasets();
    const files = await Promise.all(
        customDatasets.map((entry) => readCustomDatasetEntry(reading, entry))
    );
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
    try {
        const content = await readCustomDatasetJson(reading, entry);
        if (entry.elementType === 'Enum') {
            const identifier = datasetName(entry.pathOrUrl);
            const values = parseCustomEnum(content);
            return [{ elementType: 'Enum', source: entry.pathOrUrl, identifier, values }];
        }
        const mechanics = parseCustomMechanics(content);
        return [{ elementType: entry.elementType, source: entry.pathOrUrl, mechanics }];
    } catch (error) {
        getLogger().error(error, `Couldn't load the custom dataset ${entry.pathOrUrl}`);
        return [];
    }
}

/** The JSON of a Custom dataset's file. It throws when it cannot read it. */
async function readCustomDatasetJson(
    { files, fetch }: CustomDatasetReading,
    entry: CustomDataset
): Promise<unknown> {
    if (isFileSource(entry.source)) {
        const content = await files.readFile(entry.pathOrUrl);
        if (content === undefined) {
            throw new Error(`There is no file at ${entry.pathOrUrl}`);
        }
        return JSON.parse(content);
    }
    const response = await fetch(entry.pathOrUrl);
    if (!response.ok) {
        throw new Error(`The link answered ${response.status} ${response.statusText}`);
    }
    return response.json();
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
        const entries =
            ((await readCustomDatasetJson(reading, dataset)) as CustomDataset[] | null) ?? [];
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

function isFileSource(source?: CustomDatasetSource) {
    return source === 'File';
}

function isRelativePath(path: string) {
    return path.startsWith('.');
}
