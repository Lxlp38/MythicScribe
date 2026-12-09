import * as vscode from 'vscode';

import { getLogger } from './loggerProvider';
import {
    attributeAliasUsedInCompletions,
    Check,
    CheckLevel,
    DatasetSource,
    LogLevel,
} from '../../core/packageData';
import { CallbackProvider } from './callbackProvider';
import type { MarkKind } from '../../core/mythicnodes/readNodes';
import type { CoreSettings } from '../../core/settings';
import { customDatasetsOfSettings } from '../datasets/customDatasetCommands';

class ConfigCache<
    T extends Record<string, string | boolean | number | undefined>,
> extends CallbackProvider<'configChange'> {
    private cache: T;
    private prefix: string;
    private plugin: string;
    private configChangeEvent: vscode.Disposable | undefined;

    constructor({
        initialCache,
        prefix,
        plugin = 'MythicScribe',
    }: {
        initialCache: T;
        prefix?: string;
        plugin?: string;
    }) {
        super();
        this.cache = initialCache;
        this.prefix = prefix ? `${prefix}.` : '';
        this.plugin = plugin;
    }

    addSubscription(context: vscode.ExtensionContext) {
        if (this.configChangeEvent) {
            this.configChangeEvent.dispose();
        }

        // The prefix ends with a dot, which no section name has.
        const section = this.plugin + (this.prefix ? '.' + this.prefix.slice(0, -1) : '');
        this.configChangeEvent = vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration(section)) {
                getLogger().trace(`${section} configuration changed`);
                this.reset();
            }
        });
        context.subscriptions.push(this.configChangeEvent);
    }

    get<K extends keyof T>(key: K): T[K] {
        if (this.cache[key] === undefined) {
            this.cache[key] = vscode.workspace
                .getConfiguration(this.plugin)
                .get(this.prefix + String(key)) as T[K];
            getLogger().trace(`Config Cached: ${this.prefix}${String(key)} = ${this.cache[key]}`);
        }
        return this.cache[key];
    }

    reset() {
        for (const key in this.cache) {
            if (Object.hasOwn(this.cache, key)) {
                this.cache[key] = undefined as T[typeof key];
            }
        }
        this.runCallbacks('configChange');
    }

    dispose() {
        if (this.configChangeEvent) {
            this.configChangeEvent.dispose();
        }
        getLogger().debug(`Disposed config cache for ${this.prefix}`);
    }
}

const genericConfigCache = {
    enableMythicScriptSyntax: undefined as boolean | undefined,
    datasetSource: undefined as DatasetSource | undefined,
    attributeAliasUsedInCompletions: undefined as attributeAliasUsedInCompletions | undefined,
    alwaysEnabled: undefined as boolean | undefined,
    allowExternalTools: undefined as boolean | undefined,
    enableEmptyBracketsAutomaticRemoval: undefined as boolean | undefined,
    enableShortcuts: undefined as boolean | undefined,
    minecraftVersion: undefined as string | undefined,
    logLevel: undefined as LogLevel | undefined,
};

/** `MythicMobs`, then each file type by its title: those come with the Datasets. */
const fileRegexConfigCache: Record<string, string | undefined> = { MythicMobs: undefined };

const fileParsingPolicyConfigCache = {
    parseOnStartup: undefined as boolean | undefined,
    parseOnSave: undefined as boolean | undefined,
    parseOnModification: undefined as boolean | undefined,
    parsingGlobPattern: undefined as string | undefined,
    excludeGlobPattern: undefined as string | undefined,
    parallelParsingLimit: undefined as number | undefined,
};

const colorProviderOptionsConfigCache = {
    alwaysEnabled: undefined as boolean | undefined,
    backgroundColor: undefined as string | undefined,
    charColor: undefined as string | undefined,
};

const checksConfigCache = Object.fromEntries(Check.map((check) => [check, undefined])) as Record<
    Check,
    string | undefined
>;

const nodeGraphConfigCache = {
    wheelSensitivity: undefined as number | undefined,
};

const decorationOptions: Record<MarkKind, boolean | undefined> = {
    delayTracking: undefined as boolean | undefined,
    soundPlayback: undefined as boolean | undefined,
    specificSoundPlayback: undefined as boolean | undefined,
    createMetaskillDocumentation: undefined as boolean | undefined,
};

const editorConfigCache = {
    acceptSuggestionOnEnter: undefined as 'off' | 'smart' | 'on' | undefined,
};

class ConfigProviderImpl {
    registry: {
        generic: ConfigCache<typeof genericConfigCache>;
        fileRegex: ConfigCache<typeof fileRegexConfigCache>;
        fileParsingPolicy: ConfigCache<typeof fileParsingPolicyConfigCache>;
        colorProviderOptions: ConfigCache<typeof colorProviderOptionsConfigCache>;
        checks: ConfigCache<typeof checksConfigCache>;
        nodeGraph: ConfigCache<typeof nodeGraphConfigCache>;
        decorationOptions: ConfigCache<typeof decorationOptions>;
        editor: ConfigCache<typeof editorConfigCache>;
    };

    constructor() {
        this.registry = {
            generic: new ConfigCache({ initialCache: genericConfigCache }),
            fileRegex: new ConfigCache({ initialCache: fileRegexConfigCache, prefix: 'fileRegex' }),
            fileParsingPolicy: new ConfigCache({
                initialCache: fileParsingPolicyConfigCache,
                prefix: 'fileParsingPolicy',
            }),
            colorProviderOptions: new ConfigCache({
                initialCache: colorProviderOptionsConfigCache,
                prefix: 'colorProviderOptions',
            }),
            checks: new ConfigCache({ initialCache: checksConfigCache, prefix: 'checks' }),
            nodeGraph: new ConfigCache({ initialCache: nodeGraphConfigCache, prefix: 'nodeGraph' }),
            decorationOptions: new ConfigCache({
                initialCache: decorationOptions,
                prefix: 'decorationOptions',
            }),
            editor: new ConfigCache({
                initialCache: editorConfigCache,
                prefix: undefined,
                plugin: 'editor',
            }),
        };
    }

    addContextSubscriptions(context: vscode.ExtensionContext) {
        for (const key in this.registry) {
            this.registry[key as keyof typeof this.registry].addSubscription(context);
        }
    }
}

export const ConfigProvider = new ConfigProviderImpl();

// let configChangeFunctionCallbacks: (() => void)[] | undefined;
// function getConfigChangeFunctionCallbacks() {
//     if (configChangeFunctionCallbacks === undefined) {
//         configChangeFunctionCallbacks = [];
//     }
//     return configChangeFunctionCallbacks;
// }
// export function addConfigChangeFunction(callback: () => void) {
//     getConfigChangeFunctionCallbacks().push(callback);
// }

/**
 * The Minecraft version of the setting, of the versions that the Datasets have, newest first:
 * `latest` is the newest of them. A version that they lack resets the setting to `latest`,
 * unless they have none.
 */
function getMinecraftVersion(versions: readonly string[]): string | undefined {
    const config = vscode.workspace.getConfiguration('MythicScribe');
    const value = ConfigProvider.registry.generic.get('minecraftVersion');

    if (value === 'latest') {
        return versions[0];
    }
    // The list could not be read: the setting is kept for the next load.
    if (versions.length === 0) {
        return typeof value === 'string' ? value : undefined;
    }

    // Check if the value is invalid
    if (typeof value !== 'string' || !versions.includes(value)) {
        const inspected = config.inspect<string>('minecraftVersion');
        let target: vscode.ConfigurationTarget | undefined;

        // Determine the scope where the value is defined
        if (inspected?.workspaceFolderValue !== undefined) {
            target = vscode.ConfigurationTarget.WorkspaceFolder;
        } else if (inspected?.workspaceValue !== undefined) {
            target = vscode.ConfigurationTarget.Workspace;
        } else {
            target = vscode.ConfigurationTarget.Global;
        }

        // Update the value only in the defined scope
        config.update('minecraftVersion', undefined, target);
        getLogger().warn(
            'Invalid MythicScribe.minecraftVersion configuration value detected. Resetting to default value "latest".'
        );
        return versions[0];
    }

    return value;
}

function getEnabledPlugins(): { [key: string]: boolean } {
    const config = vscode.workspace.getConfiguration('MythicScribe');
    return config.get<{ [key: string]: boolean }>('enabledPlugins') || {};
}

let enabledPluginsCacheWasModified = false;
/** Read at the first question, so that importing this file reads no setting. */
let enabledPluginsCache: { [key: string]: boolean | undefined } | undefined;
function getEnabledPluginsCache(): { [key: string]: boolean | undefined } {
    enabledPluginsCache ??= getEnabledPlugins();
    return enabledPluginsCache;
}
function setEnabledPlugin(plugin: string, enabled: boolean = true) {
    getEnabledPluginsCache()[plugin] = enabled;
    enabledPluginsCacheWasModified = true;
}

/**
 * Reads `MythicScribe.enabledPlugins` again, in place of what was read before: whether that turned
 * a plugin on or off. A plugin that the setting does not name is on, so those that a load found
 * stay, to be written by {@link finallySetEnabledPlugins}.
 */
export function readEnabledPluginsAgain(): boolean {
    const before = getEnabledPluginsCache();
    const after: { [key: string]: boolean | undefined } = {
        ...Object.fromEntries(Object.entries(before).filter(([, enabled]) => enabled === true)),
        ...getEnabledPlugins(),
    };
    enabledPluginsCache = after;
    return Object.keys({ ...before, ...after }).some(
        (plugin) => (before[plugin] ?? true) !== (after[plugin] ?? true)
    );
}

export async function finallySetEnabledPlugins() {
    if (enabledPluginsCacheWasModified) {
        await vscode.workspace
            .getConfiguration('MythicScribe')
            .update('enabledPlugins', getEnabledPluginsCache());
        enabledPluginsCacheWasModified = false;
    }
}

/**
 * Determines whether a specified plugin is enabled.
 *
 * If the plugin is not specified (`undefined`), it is considered enabled by default.
 * If the plugin's enabled state is cached, the cached value is returned.
 * Otherwise, the function checks the enabled plugins list, updates the cache,
 * and returns the plugin's enabled state.
 *
 * @param plugin - The name of the plugin to check, or `undefined` to default to enabled.
 * @returns `true` if the plugin is enabled, `false` otherwise.
 */
function isPluginEnabled(plugin: string | undefined) {
    if (plugin === undefined) {
        return true;
    }
    const cache = getEnabledPluginsCache();
    if (cache[plugin] !== undefined) {
        return cache[plugin];
    }

    const enabledPlugins = getEnabledPlugins();
    const maybePlugin = enabledPlugins[plugin];

    if (maybePlugin === undefined) {
        setEnabledPlugin(plugin, true);
        return true;
    }

    cache[plugin] = maybePlugin;
    return maybePlugin;
}

/** The level of a Check in `MythicScribe.checks`: one that is not a level is `off`. */
function checkLevel(check: Check): CheckLevel {
    const level = ConfigProvider.registry.checks.get(check);
    return CheckLevel.find((known) => known === level) ?? 'off';
}

/** The settings that the core reads, from those of the extension: `activate` gives them to it. */
export const extensionSettings: CoreSettings = {
    datasetSource: () => ConfigProvider.registry.generic.get('datasetSource'),
    minecraftVersion: getMinecraftVersion,
    isPluginEnabled,
    fileRegex: (name) => ConfigProvider.registry.fileRegex.get(name),
    alwaysEnabled: () => ConfigProvider.registry.generic.get('alwaysEnabled'),
    customDatasets: customDatasetsOfSettings,
    parsingGlobPattern: () => ConfigProvider.registry.fileParsingPolicy.get('parsingGlobPattern'),
    excludeGlobPattern: () => ConfigProvider.registry.fileParsingPolicy.get('excludeGlobPattern'),
    parallelParsingLimit: () =>
        ConfigProvider.registry.fileParsingPolicy.get('parallelParsingLimit'),
    parseOnSave: () => ConfigProvider.registry.fileParsingPolicy.get('parseOnSave'),
    parseOnModification: () => ConfigProvider.registry.fileParsingPolicy.get('parseOnModification'),
    checkLevel,
    attributeAliasUsedInCompletions: () =>
        ConfigProvider.registry.generic.get('attributeAliasUsedInCompletions'),
    onDidChange(listener) {
        ConfigProvider.registry.checks.registerCallback('configChange', listener);
        ConfigProvider.registry.fileRegex.registerCallback('configChange', listener);
        ConfigProvider.registry.generic.registerCallback('configChange', listener);
    },
};
