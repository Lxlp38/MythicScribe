import * as vscode from 'vscode';

import { getLogger } from '../providers/loggerProvider';
import { logRejection } from '../../core/log';
import {
    ConfigProvider,
    finallySetEnabledPlugins,
    readEnabledPluginsAgain,
} from '../providers/configProvider';
import {
    addCustomDataset,
    createBundleDataset,
    removeCustomDataset,
} from './customDatasetCommands';
import { scanAllDocuments } from '../mythicnodes/utils/NodeEvents';
import { drawMarks } from '../mythicnodes/utils/NodeDecorations';
import {
    builtInBuild,
    readAndUseDatasets,
    whenDatasetsLoaded,
} from '../../core/datasets/datasetLoader';
import { downloadNewerDatasets } from '../../core/datasets/datasetCopies';
import { datasetHostOf } from './extensionDatasetHost';

/**
 * Loads the Datasets ({@link readAndUseDatasets}), which has the store read its documents again
 * (on `onDidPutInUse`, in `NodeEvents.ts`), then draws the marks and updates the enabled Plugins: what changing
 * the Custom datasets or the enabled plugins runs. A load that a later one replaces stops there.
 */
async function loadDatasets(context: vscode.ExtensionContext) {
    getLogger().debug(
        'Loading datasets from',
        ConfigProvider.registry.generic.get('datasetSource') || 'undefined'
    );

    if (!(await readAndUseDatasets(datasetHostOf(context)))) {
        return;
    }
    drawMarks();

    // Updates the plugins list based on newly found ones in datasets
    await finallySetEnabledPlugins();
}

/**
 * Loads the Datasets again each time `MythicScribe.enabledPlugins` turns a plugin on or off, so
 * that its names come and go, and the documents are read again: not when it only lists the plugins
 * that a load found.
 */
export function loadDatasetsWhenPluginsChange(context: vscode.ExtensionContext): vscode.Disposable {
    return vscode.workspace.onDidChangeConfiguration((event) => {
        if (
            event.affectsConfiguration('MythicScribe.enabledPlugins') &&
            readEnabledPluginsAgain()
        ) {
            logRejection(loadDatasets(context), 'Error while loading datasets');
        }
    });
}

/** Whether a load has run the scan, or passed it by as `parseOnStartup` is off. */
let scanned = false;

/**
 * {@link loadDatasets}, then, the first time only and with `parseOnStartup`, scans the
 * documents, at start-up, and watches the disk from then on. A later set of Datasets does not
 * scan, as the store reads again what it holds, and the sync reads the files of a kind of Node that
 * the set adds.
 */
export async function loadDatasetsAndScan(context: vscode.ExtensionContext) {
    await loadDatasets(context);
    if (scanned) {
        return;
    }
    scanned = true;
    // A later load may have replaced this one: the scan waits for a set of Datasets in use.
    await whenDatasetsLoaded();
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
