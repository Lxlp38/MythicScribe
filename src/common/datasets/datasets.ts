import * as vscode from 'vscode';

import { getLogger, logRejection } from '../providers/loggerProvider';
import { ConfigProvider, finallySetEnabledPlugins } from '../providers/configProvider';
import { addCustomDataset, createBundleDataset, removeCustomDataset } from './customDatasets';
import { scanAllDocuments } from '../mythicnodes/utils/NodeEvents';
import { builtInBuild, loadDatasetSet } from './datasetLoader';
import { downloadNewerDatasets } from './datasetCopies';

export async function loadDatasets(context: vscode.ExtensionContext) {
    getLogger().debug(
        'Loading datasets from',
        ConfigProvider.registry.generic.get('datasetSource') || 'undefined'
    );

    if (!(await loadDatasetSet(context))) {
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
        await loadDatasets(ctx);
    }

    export async function handleCreateBundleDataset(ctx: vscode.ExtensionContext) {
        await createBundleDataset();
        await loadDatasets(ctx);
    }

    export async function handleAddCustomDataset(ctx: vscode.ExtensionContext) {
        await addCustomDataset();
        await loadDatasets(ctx);
    }
}

/**
 * Loads the Datasets, then, with the setting GitHub, checks for newer ones: at startup and when
 * the user loads the Datasets. Newer ones are used once the Datasets load again, so that
 * suggestions do not change while someone types: it offers to do that now.
 */
export async function loadDatasetsAndCheckForNewer(context: vscode.ExtensionContext) {
    await loadDatasets(context);
    if (await downloadNewerDatasets(context, builtInBuild())) {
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
