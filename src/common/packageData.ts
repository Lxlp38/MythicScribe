import minecraftVersions from '../../data-v2/meta/minecraftversions.json';

/** The supported versions, newest first. */
export const MinecraftVersions: readonly string[] = minecraftVersions;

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
