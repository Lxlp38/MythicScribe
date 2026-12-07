import * as vscode from 'vscode';

import { getLogger } from '../providers/loggerProvider';
import { ConfigProvider, finallySetEnabledPlugins } from '../providers/configProvider';
import { addCustomDataset, createBundleDataset, removeCustomDataset } from './customDatasets';
import { scanAllDocuments } from '../mythicnodes/utils/NodeEvents';
import { loadDatasetSet } from './datasetLoader';

export async function loadDatasets(context: vscode.ExtensionContext) {
    // Until newer data can be downloaded, both sources load the Bundled copy.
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
