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

/** The levels of a Check, from none to the highest. */
export const CheckLevel = ['off', 'information', 'warning', 'error'] as const;
export type CheckLevel = (typeof CheckLevel)[number];
