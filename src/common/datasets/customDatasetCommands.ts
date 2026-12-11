/**
 * The commands that add, start, remove and bundle Custom datasets, and the setting that lists them. The
 * core reads the Custom datasets, in `customDatasets.ts`.
 */
import path from 'path';

import * as vscode from 'vscode';

import { type CatalogEntry, downloadDatasetCatalog } from '../../core/datasets/datasetCatalog';
import { startedCustomDataset } from '../../core/datasets/publishedDatasets';
import { getLogger } from '../../core/log';
import { changeCustomDatasetsSource } from '../migration/migration';
import { type CustomDatasetSource } from '../../core/packageData';
import { type CustomDataset } from '../../core/settings';

// The endings whose files VS Code checks against the schemas for authors: `jsonValidation` in
// package.json.
const CUSTOM_DATASET_ENDING = '.mythicdatasets.json';
const BUNDLE_ENDING = '.mythicbundle.json';

const validConfigurationTargets = [
    { label: 'Global', target: vscode.ConfigurationTarget.Global },
    { label: 'Workspace', target: vscode.ConfigurationTarget.Workspace },
];

/** What "Add Custom Dataset" can add, and how it adds each to the setting at that scope. */
const sourceChoices: (vscode.QuickPickItem & {
    add: (scope: vscode.ConfigurationTarget) => Promise<void>;
})[] = [
    {
        label: 'File',
        description: 'A Custom dataset or a Bundle on this computer',
        add: addCustomDatasetFromFile,
    },
    {
        label: 'URL',
        description: 'A Custom dataset or a Bundle online',
        add: addCustomDatasetFromLink,
    },
    {
        label: 'From the Dataset catalog',
        description: 'A Custom dataset or a Bundle that others publish',
        add: addCustomDatasetFromCatalog,
    },
    {
        label: 'New Custom Dataset',
        description: `Start a ${CUSTOM_DATASET_ENDING} file with an example Mechanic, and add it`,
        add: startCustomDataset,
    },
];

/**
 * Adds an entry without `elementType` to the setting: the loader reads the file by its content,
 * a Custom dataset of the Dataset shape or a Bundle.
 */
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

    const choice = await vscode.window.showQuickPick(sourceChoices, {
        placeHolder: 'Select a source',
    });

    if (!choice) {
        return;
    }
    getLogger().debug('addCustomDataset source:', choice.label);

    await choice.add(scope);
}

async function addCustomDatasetFromFile(scope: vscode.ConfigurationTarget) {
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

    const validPaths: vscode.Uri[] = [];

    for (const uri of fileUri) {
        try {
            const fileContent = await vscode.workspace.fs.readFile(uri);
            JSON.parse(Buffer.from(fileContent).toString('utf8'));
            getLogger().info(`File content loaded successfully.`);
            validPaths.push(uri);
        } catch (err) {
            getLogger().error(err, `Error reading file ${uri}`);
        }
    }

    for (const uri of validPaths) {
        await finalizeCustomDatasetAddition('File', uri.toString(), scope);
    }
}

/** Writes a new Custom dataset where the user says, adds it to the setting and opens it. */
async function startCustomDataset(scope: vscode.ConfigurationTarget) {
    const chosen = await vscode.window.showSaveDialog({
        saveLabel: 'Start',
        filters: { 'Custom Dataset': [CUSTOM_DATASET_ENDING.slice(1)] },
    });

    if (!chosen) {
        return;
    }

    const file = withEnding(chosen, CUSTOM_DATASET_ENDING);
    try {
        const content = `${JSON.stringify(startedCustomDataset(), null, 2)}\n`;
        await vscode.workspace.fs.writeFile(file, Buffer.from(content, 'utf8'));
        getLogger().info(`Custom dataset started at: ${file.fsPath}`);
    } catch (err) {
        getLogger().error(err, `Error starting the custom dataset ${file.fsPath}`);
        return;
    }

    await finalizeCustomDatasetAddition('File', file.toString(), scope);
    await vscode.window.showTextDocument(file);
}

/** The file with this ending, as VS Code checks it: in place of `.json`, or after the name. */
function withEnding(file: vscode.Uri, ending: string): vscode.Uri {
    if (file.path.toLowerCase().endsWith(ending)) {
        return file;
    }
    return file.with({ path: `${file.path.replace(/\.json$/i, '')}${ending}` });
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
        .showQuickPick(existingMappings.map(pickerItem), {
            placeHolder: 'Select a dataset to remove',
            canPickMany: true,
        })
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
        getLogger().info(`Mapping removed: ${dataset.pathOrUrl}`);
    }
}

/**
 * An entry as the pickers show it: by its file name, after its `elementType` if it has one, and
 * where it is. An entry without `source` is read as a URL.
 */
function pickerItem(mapping: CustomDataset) {
    const uri = vscode.Uri.parse(mapping.pathOrUrl);
    const name = uri.path.split('/').pop();
    const where = mapping.source === 'File' ? uri.fsPath : mapping.pathOrUrl;
    return {
        label: `${mapping.elementType ? `${mapping.elementType} ` : ''}${name} -> ${where}`,
        description: `Source: ${mapping.source ?? 'Link'}`,
        mapping,
    };
}

/**
 * Saves the chosen entries in a Bundle, each as it is, and may put an entry without `elementType`
 * for the Bundle in their place in the setting.
 */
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

    const datasets = await vscode.window.showQuickPick(existingMappings.map(pickerItem), {
        placeHolder: 'Select datasets to bundle',
        canPickMany: true,
    });

    if (!datasets) {
        return;
    }

    const chosen = await vscode.window.showSaveDialog({
        filters: { Bundle: [BUNDLE_ENDING.slice(1)] },
    });

    if (!chosen) {
        return;
    }

    const bundlePath = withEnding(chosen, BUNDLE_ENDING);
    getLogger().debug('createBundleDataset bundlePath:', bundlePath.fsPath);

    const bundleData = datasets.map((dataset) => inBundleAt(bundlePath, dataset.mapping));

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
        existingMappings.push({ source: 'File', pathOrUrl: bundlePath.toString() });
        await config.update('customDatasets', existingMappings, scope?.target);
        getLogger().info('Selected custom datasets replaced with the new bundle');
    }
}

/**
 * The entry as the Bundle at `bundle` lists it: a file by its path from the Bundle's folder, which
 * starts with `.` as the loader asks of a relative path, unless it is on another drive.
 */
function inBundleAt(bundle: vscode.Uri, entry: CustomDataset): CustomDataset {
    if (entry.source !== 'File') {
        return entry;
    }
    const relative = path.relative(
        path.dirname(bundle.fsPath),
        vscode.Uri.parse(entry.pathOrUrl).fsPath
    );
    if (path.isAbsolute(relative)) {
        return entry;
    }
    const posix = relative.split(path.sep).join('/');
    return { ...entry, pathOrUrl: posix.startsWith('../') ? posix : `./${posix}` };
}

async function addCustomDatasetFromLink(scope: vscode.ConfigurationTarget) {
    const pathOrUrl = await vscode.window.showInputBox({
        placeHolder: 'https://example.com/mine.mythicdatasets.json',
        prompt: 'Enter the URL of a Custom dataset or a Bundle',
    });

    if (!pathOrUrl) {
        getLogger().info('No URL provided.');
        return;
    }

    try {
        const uri = vscode.Uri.parse(pathOrUrl);
        await finalizeCustomDatasetAddition('Link', uri.toString(), scope);
        getLogger().info(`Successfully added dataset from: ${uri.toString()}`);
    } catch (err) {
        getLogger().error(err, `Error adding dataset from link: ${pathOrUrl}`);
    }
}

/**
 * Downloads the Dataset catalog, only now, and adds the `url` of the entry the user picks, with
 * the source `Link`. The catalog's entries are reviewed when they are added, not when their data changes, as
 * the list says (docs/adr/0003-the-dataset-catalog-links-to-custom-datasets-its-publishers-host.md).
 */
async function addCustomDatasetFromCatalog(scope: vscode.ConfigurationTarget) {
    let catalog: CatalogEntry[];
    try {
        catalog = await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Window, title: 'Downloading the Dataset catalog' },
            // The global fetch of the moment of the call, called as the browser asks.
            () => downloadDatasetCatalog((input, init) => fetch(input, init))
        );
    } catch (err) {
        getLogger().error(err, "Couldn't download the Dataset catalog: nothing was added");
        return;
    }

    if (catalog.length === 0) {
        getLogger().info('The Dataset catalog lists no Custom datasets yet.');
        return;
    }

    const picked = await vscode.window.showQuickPick(catalog.map(catalogPickerItem), {
        title: 'The Dataset catalog: each entry is reviewed when it is added, and its data can change afterwards',
        placeHolder: 'Select a Custom dataset or a Bundle to add',
        matchOnDescription: true,
        matchOnDetail: true,
    });

    if (!picked) {
        return;
    }

    await finalizeCustomDatasetAddition('Link', picked.entry.url, scope);
}

/** An entry of the catalog as the picker shows it: its name, Plugins and license, and what it adds. */
function catalogPickerItem(entry: CatalogEntry) {
    return {
        label: entry.name,
        description: `${entry.plugins.join(', ')} · ${entry.license}`,
        detail: entry.description,
        entry,
    };
}

async function finalizeCustomDatasetAddition(
    source: CustomDatasetSource,
    pathOrUrl: string,
    scope: vscode.ConfigurationTarget
) {
    // The scope's own entries: the merged value would copy those of another scope into this one.
    const [config, existingMappings] = getCustomDatasetConfiguration(scope);
    await config.update('customDatasets', [...existingMappings, { source, pathOrUrl }], scope);

    getLogger().info(`Mapping added: ${pathOrUrl}`);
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

/** The Custom datasets of the settings, for the core: a source of an earlier version is renamed. */
export async function customDatasetsOfSettings(): Promise<CustomDataset[]> {
    const customDatasets = getCustomDatasetConfiguration()[1];
    if (customDatasets.some(isOutdatedDataset)) {
        getLogger().debug('Outdated custom datasets to migrate found');
        await changeCustomDatasetsSource('customDatasets', 'Local File', 'File');
    }
    return customDatasets;
}

function isOutdatedDataset(dataset: CustomDataset) {
    return (dataset.source?.toString() || '') === 'Local File';
}
