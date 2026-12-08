import path from 'path';

import * as vscode from 'vscode';
import { type Mechanic } from '@common/datasets/types/Mechanic';

import {
    type AbstractScribeMechanicRegistry,
    type MechanicDataset,
    ScribeMechanicHandler,
} from './ScribeMechanic';
import { type ScribeEnumHandlerImpl } from './ScribeEnum';
import { parseCustomEnum, parseCustomMechanics } from './customDatasetParser';
import { getLogger } from '../providers/loggerProvider';
import { changeCustomDatasetsSource } from '../migration/migration';
import { CustomDatasetElementType, CustomDatasetSource } from '../packageData';
import { datasetName } from './publishedDatasets';
import { type Enum } from './types/Enum';

interface CustomDataset {
    elementType: CustomDatasetElementType;
    source?: CustomDatasetSource;
    pathOrUrl: string;
}

const validConfigurationTargets = [
    { label: 'Global', target: vscode.ConfigurationTarget.Global },
    { label: 'Workspace', target: vscode.ConfigurationTarget.Workspace },
];

export async function addCustomDataset() {
    getLogger().debug('addCustomDataset');
    const scope = await vscode.window
        .showQuickPick(validConfigurationTargets, {
            placeHolder: 'Select the scope for which you want to add the custom dataset',
        })
        .then((selection) => selection?.target);

    if (!scope) {
        return;
    }
    getLogger().debug('addCustomDataset scope:', scope.toString());

    const elementType = (await vscode.window.showQuickPick(CustomDatasetElementType, {
        placeHolder: 'Select an element type',
    })) as CustomDatasetElementType | undefined;

    if (!elementType) {
        return;
    }
    getLogger().debug('addCustomDataset elementType:', elementType);

    const source = (await vscode.window.showQuickPick(CustomDatasetSource, {
        placeHolder: 'Select a source',
    })) as CustomDatasetSource | undefined;

    if (!source) {
        return;
    }
    getLogger().debug('addCustomDataset source:', source);

    if (source === 'Link') {
        return addCustomDatasetFromLink(elementType, scope);
    }

    const fileUri = await vscode.window.showOpenDialog({
        canSelectMany: false,
        openLabel: 'Select a file',
        filters: {
            'JSON Files': ['json'],
        },
    });

    if (!fileUri || fileUri.length === 0) {
        getLogger().info('No file selected.');
        return;
    }

    getLogger().debug('addCustomDataset fileUri:', fileUri.join(', '));

    //const mechanicDatasets : MechanicDataset[] = [];
    const validPaths: vscode.Uri[] = [];

    for (const uri of fileUri) {
        try {
            const fileContent = await vscode.workspace.fs.readFile(uri);
            const data = Buffer.from(fileContent).toString('utf8');

            if (elementType === 'Enum') {
                const enumDataset = JSON.parse(data);
                if (!enumDataset) {
                    getLogger().error(
                        'Dataset Enum data is empty or invalid',
                        `Error parsing file content for ${uri}.`
                    );
                    continue;
                }
            } else {
                const mechanicdataset = JSON.parse(data) as MechanicDataset;
                if (!mechanicdataset) {
                    getLogger().error(
                        'Dataset Mechanic data is empty or invalid',
                        `Error parsing file content for ${uri}.`
                    );
                    continue;
                }
            }
            getLogger().info(`File content loaded successfully.`);
            validPaths.push(uri);
        } catch (err) {
            getLogger().error(err, `Error reading file ${uri}`);
        }
    }

    for (const uri of validPaths) {
        await finalizeCustomDatasetAddition(
            elementType as CustomDatasetElementType,
            source as CustomDatasetSource,
            uri.toString(),
            scope
        );
    }
}

export async function removeCustomDataset() {
    getLogger().debug('removeCustomDataset');
    const scope = await vscode.window.showQuickPick(validConfigurationTargets, {
        placeHolder: 'Select the scope from which you want to remove the custom dataset',
    });

    if (!scope) {
        return;
    }

    getLogger().debug('removeCustomDataset scope:', scope.target.toString());

    const [config, existingMappings] = getCustomDatasetConfiguration(scope?.target);

    const datasets = await vscode.window
        .showQuickPick(
            existingMappings.map((mapping) => ({
                label: `${mapping.elementType} ${vscode.Uri.parse(mapping.pathOrUrl).path.split('/').reverse()[0]} -> ${vscode.Uri.parse(mapping.pathOrUrl).path}`,
                description: `Source: ${mapping.source}`,
                mapping,
            })),
            {
                placeHolder: 'Select a dataset to remove',
                canPickMany: true,
            }
        )
        .then((selection) => selection?.map((item) => item.mapping));

    // Saving an unchanged list would give a Workspace without datasets of its own an empty one, hiding the Global ones.
    if (!datasets?.length) {
        return;
    }

    getLogger().debug(
        'removeCustomDataset datasets:',
        datasets.map((dataset) => dataset.pathOrUrl).join(', ')
    );

    for (const dataset of datasets) {
        existingMappings.splice(existingMappings.indexOf(dataset), 1);
    }

    await config.update('customDatasets', existingMappings, scope.target);

    for (const dataset of datasets) {
        getLogger().info(`Mapping removed: ${dataset.elementType} -> ${dataset.pathOrUrl}`);
    }
}

export async function createBundleDataset() {
    getLogger().debug('createBundleDataset');
    const scope = await vscode.window.showQuickPick(validConfigurationTargets, {
        placeHolder: 'Select the scope for which you want to create the bundle',
    });

    if (!scope) {
        return;
    }

    getLogger().debug('createBundleDataset scope:', scope.target.toString());

    const [config, existingMappings] = getCustomDatasetConfiguration(scope?.target);

    const datasets = await vscode.window.showQuickPick(
        existingMappings.map((mapping) => ({
            label: `${mapping.elementType} ${vscode.Uri.parse(mapping.pathOrUrl).path.split('/').reverse()[0]} -> ${vscode.Uri.parse(mapping.pathOrUrl).path}`,
            description: `Source: ${mapping.source}`,
            mapping,
        })),
        {
            placeHolder: 'Select datasets to bundle',
            canPickMany: true,
        }
    );

    if (!datasets) {
        return;
    }

    const bundlePath = await vscode.window.showSaveDialog({
        filters: {
            'JSON Files': ['json'],
        },
    });

    if (!bundlePath) {
        return;
    }

    getLogger().debug('createBundleDataset bundlePath:', bundlePath.fsPath);

    const bundleData = datasets.map((dataset) => {
        if (dataset.mapping.source === 'File') {
            const bundleDir = path.dirname(bundlePath.fsPath);
            const relativePath = path.relative(
                bundleDir,
                vscode.Uri.parse(dataset.mapping.pathOrUrl).fsPath
            );
            return { ...dataset.mapping, pathOrUrl: relativePath };
        }
        return dataset.mapping;
    });

    const shoudReplaceSelectedCustomDatasetsWithBundle = await vscode.window.showQuickPick(
        [
            { label: 'Yes', value: true },
            { label: 'No', value: false },
        ],
        {
            placeHolder: 'Replace selected custom datasets with the new bundle?',
        }
    );

    if (shoudReplaceSelectedCustomDatasetsWithBundle === undefined) {
        return;
    }

    getLogger().debug(
        'createBundleDataset shoudReplaceSelectedCustomDatasetsWithBundle:',
        shoudReplaceSelectedCustomDatasetsWithBundle.value.toString()
    );

    try {
        await vscode.workspace.fs.writeFile(
            bundlePath,
            Buffer.from(JSON.stringify(bundleData, null, 2), 'utf8')
        );
        getLogger().info(`Bundle created at: ${bundlePath.fsPath}`);
    } catch (err) {
        getLogger().error(err, `Error creating bundle: `);
        return;
    }

    if (shoudReplaceSelectedCustomDatasetsWithBundle.value) {
        for (const dataset of datasets) {
            const index = existingMappings.indexOf(dataset.mapping);
            if (index !== -1) {
                existingMappings.splice(index, 1);
            }
        }
        existingMappings.push({
            elementType: 'Bundle',
            source: 'File',
            pathOrUrl: bundlePath.toString(),
        });
        await config.update('customDatasets', existingMappings, scope?.target);
        getLogger().info('Selected custom datasets replaced with the new bundle');
    }
}

async function addCustomDatasetFromLink(elementtype: string, scope: vscode.ConfigurationTarget) {
    const pathOrUrl = await vscode.window.showInputBox({
        placeHolder: 'Enter a path or URL',
        prompt: 'Enter a path or URL',
    });

    if (!pathOrUrl) {
        getLogger().info('No path or URL provided.');
        return;
    }

    try {
        // Parse the input as a URI
        const uri = vscode.Uri.parse(pathOrUrl);

        // Pass the URI as a string to the finalize function
        await finalizeCustomDatasetAddition(
            elementtype as CustomDatasetElementType,
            'Link',
            uri.toString(),
            scope
        );

        getLogger().info(`Successfully added dataset from: ${uri.toString()}`);
    } catch (err) {
        getLogger().error(err, `Error adding dataset from link: ${pathOrUrl}`);
    }
}

async function finalizeCustomDatasetAddition(
    elementType: CustomDatasetElementType,
    source: CustomDatasetSource,
    pathOrUrl: string,
    scope: vscode.ConfigurationTarget
) {
    const [config, existingMappings] = getCustomDatasetConfiguration();
    existingMappings.push({ elementType, source, pathOrUrl });
    await config.update('customDatasets', existingMappings, scope);

    getLogger().info(`Mapping added: ${elementType} -> ${pathOrUrl}`);
}

function getCustomDatasetConfiguration(
    scope?: vscode.ConfigurationTarget
): [vscode.WorkspaceConfiguration, CustomDataset[]] {
    const config = vscode.workspace.getConfiguration('MythicScribe');

    if (scope) {
        const inspect = config.inspect<CustomDataset[]>('customDatasets');
        switch (scope) {
            case vscode.ConfigurationTarget.Global:
                return [config, inspect?.globalValue || []];
            case vscode.ConfigurationTarget.Workspace:
                return [config, inspect?.workspaceValue || []];
        }
    }

    const existingMappings = config.get<CustomDataset[]>('customDatasets') || [];

    return [config, existingMappings];
}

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
export async function readCustomDatasets(): Promise<CustomDatasetFile[]> {
    const customDatasets = getCustomDatasetConfiguration()[1];
    if (customDatasets.some(isOutdatedDataset)) {
        getLogger().debug('Outdated custom datasets to migrate found');
        await changeCustomDatasetsSource('customDatasets', 'Local File', 'File');
    }
    const files = await Promise.all(customDatasets.map((entry) => readCustomDatasetEntry(entry)));
    return files.flat();
}

async function readCustomDatasetEntry(
    entry: CustomDataset,
    stack?: string[]
): Promise<CustomDatasetFile[]> {
    getLogger().debug('Reading custom dataset entry:', entry.pathOrUrl);
    if (entry.elementType === 'Bundle') {
        return readBundleDataset(entry, stack);
    }
    try {
        const content = await readCustomDatasetJson(entry);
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
async function readCustomDatasetJson(entry: CustomDataset): Promise<unknown> {
    if (isFileSource(entry.source)) {
        const content = await vscode.workspace.fs.readFile(vscode.Uri.parse(entry.pathOrUrl));
        return JSON.parse(Buffer.from(content).toString('utf8'));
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
    dataset: CustomDataset,
    stack: string[] = ['MythicScribe']
): Promise<CustomDatasetFile[]> {
    getLogger().debug('Loading bundle dataset:', dataset.pathOrUrl);

    if (stack.includes(dataset.pathOrUrl)) {
        stack.push(dataset.pathOrUrl);
        getLogger().trace('Circular reference detected in Bundle:\n', stack.join(' -> '));
        getLogger().error(
            stack.map((value) => path.basename(value)).join(' -> '),
            'Circular reference detected in Bundle:\n'
        );
        return [];
    }
    stack.push(dataset.pathOrUrl);

    try {
        const fileUri = vscode.Uri.parse(dataset.pathOrUrl);
        const entries = ((await readCustomDatasetJson(dataset)) as CustomDataset[] | null) ?? [];
        const files: CustomDatasetFile[] = [];
        for (const entry of entries) {
            if (isRelativePath(entry.pathOrUrl)) {
                const datasetDirUri = isFileSource(entry.source)
                    ? vscode.Uri.file(path.dirname(fileUri.fsPath))
                    : vscode.Uri.parse(path.dirname(fileUri.toString()));
                const entryUri = vscode.Uri.joinPath(datasetDirUri, entry.pathOrUrl);
                entry.pathOrUrl = entryUri.toString();
                entry.source = dataset.source;
                getLogger().debug('Resolved relative path:', entry.pathOrUrl);
            }
            files.push(...(await readCustomDatasetEntry(entry, stack)));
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

function isOutdatedDataset(dataset: CustomDataset) {
    return (dataset.source?.toString() || '') === 'Local File';
}
