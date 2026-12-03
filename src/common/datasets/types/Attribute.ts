// These types follow `dataset_contract.py` of MythicChecker, which decides the shape.

/** What a value is. An Attribute is never a `csv`: its `list` already has commas. */
export type TypeWord =
    | 'boolean'
    | 'string'
    | 'integer'
    | 'float'
    | 'vector'
    | 'rgb'
    | 'enum'
    | 'list'
    | 'csv'
    | 'section'
    | 'sections'
    | 'map'
    | 'tuple';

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
    /**
     * What each element of a `list` is: a value of this Enum, a line of this Object type,
     * or a built-in type.
     */
    of?: string;
    values?: (string | Range)[];
    /** The Java class that the plugin reads it as, such as `PlaceholderInteger`. */
    codeType?: string;
    description: string | null;
    link?: string;
    default_value: string | null;
    inheritable?: boolean;
}
