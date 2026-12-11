export const DatasetSource = ['Local', 'GitHub'] as const;
export type DatasetSource = (typeof DatasetSource)[number];

export const attributeAliasUsedInCompletions = ['main', 'shorter', 'longer'] as const;
export type attributeAliasUsedInCompletions = (typeof attributeAliasUsedInCompletions)[number];

export const CustomDatasetElementType = [
    'Bundle',
    'Enum',
    'Mechanic',
    'Condition',
    'Trigger',
    'Targeter',
    'AIGoal',
    'AITarget',
    'ConsumeEffect',
] as const;
export type CustomDatasetElementType = (typeof CustomDatasetElementType)[number];

export const CustomDatasetSource = ['File', 'Link'] as const;
export type CustomDatasetSource = (typeof CustomDatasetSource)[number];

export const LogLevel = ['error', 'warn', 'info', 'debug', 'trace'] as const;
export type LogLevel = (typeof LogLevel)[number];

/** The Checks: each kind of Finding that the user can set a level for (`checks.ts`). */
export const Check = [
    'duplicate-template',
    'duplicate-entry',
    'missing-node',
    'unknown-name',
    'disabled-plugin-name',
] as const;
export type Check = (typeof Check)[number];

/** What each Check reports, as the `MythicScribe.checks` setting and the completions of a line comment say it. */
export const checkDescriptions: Record<Check, string> = {
    'duplicate-template': 'A template given twice in one config.',
    'duplicate-entry':
        "The same name twice in a list that must be unique, such as a stat's `TriggerStats`.",
    'missing-node': 'A name of a mob, item, metaskill or the like that no file defines.',
    'unknown-name':
        'A name on a mechanic line that no dataset knows. `warning` is suggested: MythicMobs rejects an unknown mechanic.',
    'disabled-plugin-name':
        'A name on a mechanic line that only a plugin disabled in `MythicScribe.enabledPlugins` knows. `information` is suggested: you chose to disable the plugin.',
};

/** The levels of a Check, from none to the highest. */
export const CheckLevel = ['off', 'information', 'warning', 'error'] as const;
export type CheckLevel = (typeof CheckLevel)[number];

/**
 * The endings of the files that VS Code checks against the schemas for authors, by `jsonValidation`
 * in package.json: a Custom dataset's and a Bundle's.
 */
export const CUSTOM_DATASET_ENDING = '.mythicdatasets.json';
export const BUNDLE_ENDING = '.mythicbundle.json';
