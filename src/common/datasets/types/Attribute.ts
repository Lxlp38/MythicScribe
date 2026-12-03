// These types follow `dataset_contract.py` of MythicChecker, which decides the shape.

export const typeWords = [
    'boolean',
    'string',
    'integer',
    'float',
    'vector',
    'rgb',
    'enum',
    'list',
    'section',
    'map',
    'tuple',
] as const;

/** What a value is. */
export type TypeWord = (typeof typeWords)[number];

/**
 * Every number from one to another, written with that many decimals. For a `vector`,
 * every `x,y,z` point with each axis in the range.
 */
export interface Range {
    from: number;
    to: number;
    step: number;
    decimals?: number;
}

export interface Attribute {
    name: string[];
    type?: TypeWord;
    /** The Enum that an `enum` is a value of. One with no name has `values` instead. */
    enum?: string;
    /** What each element of a `list` is: a value of this Enum, or a line of this kind. */
    of?: string;
    values?: (string | Range)[];
    /** The Java class that the plugin reads it as, such as `PlaceholderInteger`. */
    codeType?: string;
    description: string | null;
    link?: string;
    default_value: string | null;
    inheritable?: boolean;
}
