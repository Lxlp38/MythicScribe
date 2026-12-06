// These types follow `dataset_contract.py` of MythicChecker, which decides the shape.

/** A Placeholder Dataset, one per Plugin: each placeholder, such as `caster.absorption`. */
export interface PlaceholderDataset {
    [name: string]: Placeholder;
}

export interface Placeholder {
    /** Its other names, written as its name is. */
    aliases: string[];
    description: string;
    /** The type of what it returns, which its Meta keywords apply to; `ALL` when unknown. */
    returnType: string;
}

/** The Meta keyword Dataset lists every Meta keyword. */
export interface MetaKeyword {
    /** Without its dot: `add{amount=[Integer]}`. */
    keyword: string;
    /** The type it applies to, `ALL` for every type. */
    originType: string;
    returnType: string;
    /** What it returns. */
    returnValue: string;
}
