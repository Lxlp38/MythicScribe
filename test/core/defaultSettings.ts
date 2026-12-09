import packageJson from '../../package.json';
import type {
    attributeAliasUsedInCompletions,
    Check,
    CheckLevel,
} from '../../src/core/packageData';
import { type CoreSettings } from '../../src/core/settings';

const settings = packageJson.contributes.configuration.properties;
const fileRegex: Record<string, string | undefined> = settings['MythicScribe.fileRegex'].default;
const fileParsingPolicy = settings['MythicScribe.fileParsingPolicy'].default;
const enabledPlugins: Record<string, boolean | undefined> =
    settings['MythicScribe.enabledPlugins'].default;
const checks: Record<Check, CheckLevel> = settings['MythicScribe.checks'].default as Record<
    Check,
    CheckLevel
>;

/**
 * The settings that the extension gives the core when the user set none, with `datasetSource`
 * set to `Local`, as the VS Code test run sets it: the tests run on the data of this checkout.
 */
export function defaultSettings(more: Partial<CoreSettings> = {}): CoreSettings {
    return {
        datasetSource: () => 'Local',
        minecraftVersion: (versions) => versions[0],
        isPluginEnabled: (plugin) => plugin === undefined || enabledPlugins[plugin] !== false,
        fileRegex: (name) => fileRegex[name],
        alwaysEnabled: () => settings['MythicScribe.alwaysEnabled'].default,
        customDatasets: () => Promise.resolve([]),
        parsingGlobPattern: () => fileParsingPolicy.parsingGlobPattern,
        excludeGlobPattern: () => fileParsingPolicy.excludeGlobPattern,
        parallelParsingLimit: () => fileParsingPolicy.parallelParsingLimit,
        parseOnSave: () => fileParsingPolicy.parseOnSave,
        parseOnModification: () => fileParsingPolicy.parseOnModification,
        checkLevel: (check) => checks[check],
        attributeAliasUsedInCompletions: () =>
            settings['MythicScribe.attributeAliasUsedInCompletions'].default as
                attributeAliasUsedInCompletions | undefined,
        onDidChange: () => undefined,
        ...more,
    };
}
