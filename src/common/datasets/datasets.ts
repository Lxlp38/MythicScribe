import * as vscode from 'vscode';

import { getLogger } from '../providers/loggerProvider';
import { logRejection } from '../../core/log';
import { ConfigProvider, finallySetEnabledPlugins } from '../providers/configProvider';
import {
    addCustomDataset,
    createBundleDataset,
    removeCustomDataset,
} from './customDatasetCommands';
import { scanAllDocuments } from '../mythicnodes/utils/NodeEvents';
import { builtInBuild, readAndUseDatasets } from '../../core/datasets/datasetLoader';
import { downloadNewerDatasets } from '../../core/datasets/datasetCopies';
import { datasetHostOf } from './extensionDatasetHost';

/**
 * Loads the Datasets ({@link readAndUseDatasets}), then updates the enabled Plugins and, with
 * `parseOnStartup`, scans the documents again: what changing the Custom datasets runs. A load
 * that a later one replaces stops there.
 */
export async function loadDatasetsAndScan(context: vscode.ExtensionContext) {
    getLogger().debug(
        'Loading datasets from',
        ConfigProvider.registry.generic.get('datasetSource') || 'undefined'
    );

    if (!(await readAndUseDatasets(datasetHostOf(context)))) {
        return;
    }

    // Updates the plugins list based on newly found ones in datasets
    await finallySetEnabledPlugins();
    if (ConfigProvider.registry.fileParsingPolicy.get('parseOnStartup')) {
        await scanAllDocuments();
    }
}

export namespace CustomDatasetsHandling {
    export async function handleRemoveCustomDataset(ctx: vscode.ExtensionContext) {
        await removeCustomDataset();
        await loadDatasetsAndScan(ctx);
    }

    export async function handleCreateBundleDataset(ctx: vscode.ExtensionContext) {
        await createBundleDataset();
        await loadDatasetsAndScan(ctx);
    }

    export async function handleAddCustomDataset(ctx: vscode.ExtensionContext) {
        await addCustomDataset();
        await loadDatasetsAndScan(ctx);
    }
}

/**
 * {@link loadDatasetsAndScan}, then, with the setting GitHub, downloads newer Datasets: at startup
 * and when the user loads the Datasets. Newer ones are used once the Datasets load again, so that
 * suggestions do not change while someone types: it offers to do that now.
 */
export async function loadDatasetsAndDownloadNewer(context: vscode.ExtensionContext) {
    await loadDatasetsAndScan(context);
    if (await downloadNewerDatasets(datasetHostOf(context), builtInBuild())) {
        // Settles when the user answers the notice: not awaited.
        logRejection(
            getLogger().options(
                'MythicScribe downloaded newer datasets. They are used from the next start.',
                { 'Reload now': { type: 'command', target: 'MythicScribe.loadDatasets' } }
            ),
            'Error while offering to reload the datasets'
        );
    }
}
