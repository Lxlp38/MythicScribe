import type * as vscode from 'vscode';

import { EnumDatasetValue } from './datasets/types/Enum';
import type { LineObjectType } from './datasets/types/Schema';

export enum SchemaElementTypes {
    BOOLEAN = 'boolean',
    STRING = 'string',
    INTEGER = 'integer',
    FLOAT = 'float',

    VECTOR = 'vector',
    RGB = 'rgb',

    LIST = 'list',

    KEY = 'key',
    KEY_LIST = 'key_list',

    ENTRY_LIST = 'entry_list',

    ENUM = 'enum',

    /** Several values on one line, separated by commas. */
    CSV = 'csv',
}

export enum SchemaElementSpecialKeys {
    WILDKEY = '*KEY',
    ARRAYKEY = '*ARRAY',
}

type BaseSchemaElement = {
    link?: string;
    description: string;
    /** What the option is when it is not written, in Markdown. */
    default?: string;
    values?: string[];
    display?: string;
    plugin?: string;
    possibleKeyValues?: () => Map<string, EnumDatasetValue>;
    /** The Object type that each line of a list is of. */
    lines?: LineObjectType;
    /** The Trigger types that its lines run on. */
    triggers?: string[];
    /** The other names of the option in its section: its Aliases. */
    aliases?: string[];
    /** In the element of an Alias: the option that it is another name of. */
    aliasOf?: string;
};

export type EntrySchemaElement = {
    entries?: Array<SchemaElement>;
};

export type EnumSchemaElement = BaseSchemaElement & {
    type: SchemaElementTypes.ENUM;
    dataset: string;
};
export type ListSchemaElement = BaseSchemaElement &
    EntrySchemaElement & {
        type: SchemaElementTypes.LIST;
        dataset?: string;
        keys?: SchemaKeys;
    };
type KeySchemaElement = BaseSchemaElement & {
    type: SchemaElementTypes.KEY;
    keys: SchemaKeys;
    maxDepth?: boolean;
};
type EntryListSchemaElement = BaseSchemaElement &
    EntrySchemaElement & {
        type: SchemaElementTypes.ENTRY_LIST;
        entries: Array<SchemaElement>;
    };
export type CsvSchemaElement = BaseSchemaElement & {
    type: SchemaElementTypes.CSV;
    dataset?: string;
};
type OtherSchemaElement = BaseSchemaElement & {
    type: Exclude<
        SchemaElementTypes,
        | SchemaElementTypes.ENUM
        | SchemaElementTypes.LIST
        | SchemaElementTypes.KEY
        | SchemaElementTypes.ENTRY_LIST
        | SchemaElementTypes.CSV
    >;
};

export type SchemaElement =
    | EnumSchemaElement
    | ListSchemaElement
    | KeySchemaElement
    | EntryListSchemaElement
    | CsvSchemaElement
    | OtherSchemaElement;

type DefaultSchemaElementMap = Record<string, SchemaElement>;
type SpecialSchemaElementBaseMap = { display: string };

export type WildKeySchemaElement = SpecialSchemaElementBaseMap &
    (KeySchemaElement | ListSchemaElement);
export type ArrayKeySchemaElement = SpecialSchemaElementBaseMap & {
    possibleKeyValues: () => Map<string, EnumDatasetValue>;
} & SchemaElement;

type SpecialKeys = {
    // When this key is present, it indicates that any key is allowed here.
    [SchemaElementSpecialKeys.WILDKEY]: WildKeySchemaElement;
    // When this key is present, it indicates that the possible keys are those found in the specified enum dataset.
    [SchemaElementSpecialKeys.ARRAYKEY]: ArrayKeySchemaElement;
};

export type Schema = DefaultSchemaElementMap & Partial<SpecialKeys>;

/** Where in a file a Schema is asked for. */
export interface SchemaContext {
    /** The name of the Node, such as the mob whose variables are options. */
    node?: string;
    /** The document it is asked in, with its text as it is now, saved or not. */
    document?: { uri: vscode.Uri; text: string };
}

/** The options of a section: a Schema, or one that depends on where it is asked for. */
export type SchemaKeys = Schema | ((context?: SchemaContext) => Schema);

/** The keys that hold lines of each Object type. Filled from `meta/keyaliases.json`. */
export const keyAliases = {
    Skills: [] as string[],
    Conditions: [] as string[],
    AITargetSelectors: [] as string[],
    AIGoalSelectors: [] as string[],
    ConsumeEffects: [] as string[],
};

export const registryKey = [
    'metaskill',
    'mob',
    'item',
    'droptable',
    'stat',
    'pin',
    'placeholder',
    'randomspawn',
    'equipmentset',
    'archetype',
    'talenttree',
    'reagent',
    'experiencecurve',
    'experiencesource',
    'point',
    'menu',
    'achievement',
    'enchantment',
] as const;
export type registryKey = (typeof registryKey)[number];

/** Whether a name is a kind of Node. */
export function isRegistryKey(name: string): name is registryKey {
    return (registryKey as readonly string[]).includes(name);
}

export const extendedRegistryKey = [...registryKey, 'furniture', 'block', 'spell'] as const;
export type extendedRegistryKey = (typeof extendedRegistryKey)[number];

export function getKeySchema(maybeSchema: SchemaKeys, context?: SchemaContext): Schema {
    if (typeof maybeSchema === 'function') {
        return maybeSchema(context);
    }
    return maybeSchema;
}
