import * as fs from 'fs';
import * as path from 'path';

import {
    attributeAliasUsedInCompletions,
    Check,
    CheckLevel,
    CustomDatasetElementType,
    CustomDatasetSource,
    DatasetSource,
    LogLevel,
} from '../../src/core/packageData';
import { type FileType, getFileRegex } from '../../src/core/fileTypes';
import { META_DATASETS } from '../../src/core/datasets/publishedDatasets';
import { readBundledCopy } from './publishedDatasets';

type SettingValues = { [key: string]: { values: readonly string[]; default?: string } };

const settingValues = (minecraftVersions: string[]): SettingValues => ({
    minecraftVersion: { values: ['latest', ...minecraftVersions] },
    datasetSource: { values: DatasetSource, default: 'GitHub' },
    attributeAliasUsedInCompletions: { values: attributeAliasUsedInCompletions },
    'customDatasets.elementType': { values: CustomDatasetElementType },
    'customDatasets.source': { values: CustomDatasetSource },
    logLevel: { values: LogLevel, default: 'debug' },
});

/** What each Check reports, as the `MythicScribe.checks` setting says it. */
const checkDescriptions: Record<Check, string> = {
    'duplicate-template': 'A template given twice in one config.',
    'duplicate-entry':
        "The same name twice in a list that must be unique, such as a stat's `TriggerStats`.",
    'missing-node': 'A name of a mob, item, metaskill or the like that no file defines.',
    'unknown-name':
        'A name on a mechanic line that no dataset knows. `warning` is suggested: MythicMobs rejects an unknown mechanic.',
    'disabled-plugin-name':
        'A name on a mechanic line that only a plugin disabled in `MythicScribe.enabledPlugins` knows. `information` is suggested: you chose to disable the plugin.',
};

/** The `MythicScribe.checks` setting: one level per Check, each `off` by default. */
function writeChecks(setting: { properties: object; default: object }): void {
    setting.properties = Object.fromEntries(
        Check.map((check) => [
            check,
            {
                type: 'string',
                enum: CheckLevel,
                default: 'off',
                markdownDescription: checkDescriptions[check],
            },
        ])
    );
    setting.default = Object.fromEntries(Check.map((check) => [check, 'off']));
}

export function writePackageData() {
    console.log('Writing package data...');
    const datasets = readBundledCopy();
    const fileTypes = datasets.object<Record<string, FileType>>(META_DATASETS.fileTypes);
    const plugins = datasets.list<string>(META_DATASETS.plugins);
    const map = settingValues(datasets.list<string>(META_DATASETS.minecraftVersions));
    let count = 0;
    const packageJsonPath = path.resolve(__dirname, '../../package.json');
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));

    for (const key in map) {
        count++;
        if (key.includes('.')) {
            const [parent, child] = key.split('.');
            packageJson.contributes.configuration.properties[
                `MythicScribe.${parent}`
            ].items.properties[child].enum = map[key as keyof typeof map].values;
            console.log(`Wrote property MythicScribe.${parent}.${child}`);
            continue;
        }
        packageJson.contributes.configuration.properties[`MythicScribe.${key}`].enum =
            map[key as keyof typeof map].values;
        packageJson.contributes.configuration.properties[`MythicScribe.${key}`].default =
            map[key as keyof typeof map].default ?? map[key as keyof typeof map].values[0];
        console.log(
            `Wrote property MythicScribe.${key}` +
                (map[key as keyof typeof map].default
                    ? ` with default ${map[key as keyof typeof map].default}`
                    : '')
        );
    }

    packageJson.contributes.configuration.properties['MythicScribe.enabledPlugins'].default =
        Object.fromEntries(plugins.map((plugin) => [plugin, true]));

    writeChecks(packageJson.contributes.configuration.properties['MythicScribe.checks']);
    console.log('Wrote property MythicScribe.checks');

    const fileRegex = packageJson.contributes.configuration.properties['MythicScribe.fileRegex'];
    const mythicMobs = [fileRegex.properties.MythicMobs, fileRegex.default.MythicMobs];
    fileRegex.properties = { MythicMobs: mythicMobs[0] };
    fileRegex.default = { MythicMobs: mythicMobs[1] };
    for (const fileType of Object.values(fileTypes)) {
        fileRegex.properties[fileType.title] = {
            type: 'string',
            description: `Regex to identify ${fileType.title} files.`,
        };
        fileRegex.default[fileType.title] = getFileRegex(fileType);
    }

    fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2));
    console.log(`Wrote ${count} properties to package.json.`);
}
