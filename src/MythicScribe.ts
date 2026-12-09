import { globalCallbacks } from '@common/providers/callbackProvider';
import * as vscode from 'vscode';
import { openAuraFXWebview } from '@common/webviews/views/aurafx';
import { openMinecraftSoundsWebview } from '@common/webviews/views/minecraftsounds';
import { scribeCodeLensProvider } from '@common/providers/codeLensProvider';
import { createDocumentationFromSkillParameters } from '@common/mythicnodes/comment-parser/metaskillDocumentation';
import { ConfigProvider, extensionSettings } from '@common/providers/configProvider';
import { nodeDecorations } from '@common/mythicnodes/utils/NodeDecorations';
import { loadNodeEvents } from '@common/mythicnodes/utils/NodeEvents';
import { mobVariables } from '@core/datasets/schemaDatasets';
import { getMobVariables } from '@core/schemas/actions/getMobVariables';
import { nodeStore } from '@common/providers/nodeStoreProvider';
import { registerProviders } from '@common/providers/registerProviders';

import { getFormatter } from './common/formatter/formatter';
import { doVersionSpecificMigrations } from './common/migration/migration';
import { getLogger, openLogs, showInfoMessageWithOptions } from './common/providers/loggerProvider';
import { logRejection, setLogger } from './core/log';
import { setSettings } from './core/settings';
import {
    CustomDatasetsHandling,
    loadDatasetsAndDownloadNewer,
    loadDatasetsWhenPluginsChange,
} from './common/datasets/datasets';
import { whenDatasetsLoaded } from './core/datasets/datasetLoader';
import { deleteLeftoverStorage } from './core/datasets/datasetCopies';
import { datasetHostOf } from './common/datasets/extensionDatasetHost';
import { scribeColorProvider } from './common/color/colorprovider';
import { insertColor } from './common/color/insertColor';
import { setColorInserter } from './core/datasets/ScribeEnum';
import { showNodeGraph } from './common/mythicnodes/nodeView';
import { putSelectionInsideInlineMetaskill } from './common/completions/component/inlinemetaskillCompletionProvider';

/** What the extension gives to those that activate it, such as the tests. */
export interface MythicScribeApi {
    whenDatasetsLoaded: typeof whenDatasetsLoaded;
}

export async function activate(context: vscode.ExtensionContext): Promise<MythicScribeApi> {
    const logger = getLogger();
    setLogger(logger);
    setSettings(extensionSettings);
    setColorInserter(insertColor);

    logger.debug('Extension Activated');
    logger.addScribeLogLevelProvider(() => ConfigProvider.registry.generic.get('logLevel'));
    logger.addConfigCallbackProvider(ConfigProvider.registry.generic);
    logger.updateLogLevel();

    ConfigProvider.addContextSubscriptions(context);

    nodeDecorations.addContext(context);
    loadNodeEvents(context);

    mobVariables.value = (schemaContext) => getMobVariables(schemaContext, nodeStore);

    // Run pre-activation callbacks
    globalCallbacks.activation.runCallbacks('pre-activation', context);

    // Check if the extension has been updated
    if (checkExtensionVersion(context)) {
        // Run migrations if so
        getLogger().debug('Running migrations');
        await doVersionSpecificMigrations(vscode.ConfigurationTarget.Global);
    }
    await doVersionSpecificMigrations(vscode.ConfigurationTarget.Workspace);

    logRejection(loadDatasetsAndDownloadNewer(context), 'Error while loading datasets');
    logRejection(
        deleteLeftoverStorage(datasetHostOf(context)),
        'Error while deleting what is left in the storage'
    );

    context.subscriptions.push(
        // Completions, hovers, Links and text listeners
        ...registerProviders(),
        loadDatasetsWhenPluginsChange(context),

        // Commands
        vscode.commands.registerCommand('MythicScribe.addCustomDataset', () =>
            CustomDatasetsHandling.handleAddCustomDataset(context)
        ),
        vscode.commands.registerCommand('MythicScribe.removeCustomDataset', () =>
            CustomDatasetsHandling.handleRemoveCustomDataset(context)
        ),
        vscode.commands.registerCommand('MythicScribe.createBundleDataset', () =>
            CustomDatasetsHandling.handleCreateBundleDataset(context)
        ),
        vscode.commands.registerCommand('MythicScribe.openLogs', openLogs),
        vscode.commands.registerCommand('MythicScribe.loadDatasets', () =>
            loadDatasetsAndDownloadNewer(context)
        ),
        vscode.commands.registerCommand('MythicScribe.showNodeGraph', () => showNodeGraph(context)),
        vscode.commands.registerCommand(
            'MythicScribe.putSelectionInsideInlineMetaskill',
            putSelectionInsideInlineMetaskill
        ),
        vscode.commands.registerCommand('MythicScribe.openSettings', () => {
            vscode.commands.executeCommand('workbench.action.openSettings', 'MythicScribe');
        }),

        vscode.commands.registerCommand('MythicScribe.external.aurafx', () => openAuraFXWebview()),
        vscode.commands.registerCommand('MythicScribe.external.minecraftsounds', () =>
            openMinecraftSoundsWebview()
        ),
        vscode.commands.registerCommand(
            'MythicScribe.external.minecraftsounds.playback',
            openMinecraftSoundsWebview
        ),
        vscode.commands.registerCommand(
            'MythicScribe.createMetaskillDocumentation',
            createDocumentationFromSkillParameters
        ),

        // Formatter
        getFormatter(),

        // Color Provider
        vscode.languages.registerColorProvider('mythicscript', scribeColorProvider),

        // CodeLens Provider
        vscode.languages.registerCodeLensProvider(
            { scheme: 'file', language: 'mythicscript' },
            scribeCodeLensProvider
        )
    );

    // Run post-activation callbacks
    globalCallbacks.activation.runCallbacks('post-activation', context);

    return { whenDatasetsLoaded };
}

export function deactivate() {}

export function checkExtensionVersion(context: vscode.ExtensionContext): boolean {
    const version = context.extension.packageJSON.version;
    const savedVersion = context.globalState.get<string>('extensionVersion');
    getLogger().debug(`Current version: ${version}, Saved version: ${savedVersion}`);
    if (version && version !== savedVersion) {
        const checkExtensionVersionOptions: Parameters<typeof showInfoMessageWithOptions>[1] = {
            'Check Changelogs': {
                target: 'https://github.com/Lxlp38/MythicScribe/blob/master/CHANGELOG.md',
                type: 'external',
            },
        };
        logRejection(
            showInfoMessageWithOptions(
                `Updated MythicScribe to version ${version}\nYou may need to restart VSCode for changes to take effect`,
                checkExtensionVersionOptions
            ),
            'Error while showing the update message'
        );
        context.globalState.update('extensionVersion', version);
        return true;
    }
    return false;
}
