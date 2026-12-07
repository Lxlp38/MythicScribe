// These types follow `dataset_contract.py` of MythicChecker, which decides the shape.
import { Range, TypeWord } from './Attribute';

/** An option of a Schema, or a part of its lines. */
export interface SchemaOption {
    type: TypeWord;
    description: string;
    /**
     * Its other names in the same section, which the code also reads, written as the
     * code writes them (`Armour` for `Armor`).
     */
    aliases?: string[];
    /** What the option is when it is not written: its Default cell, as the wiki writes it. */
    default?: string;
    link?: string;
    plugin?: string;
    display?: string;
    /** The Enum that an `enum` is a value of. One with no name has `values` instead. */
    enum?: string;
    /**
     * What each element of a `list` or `csv` is: a value of this Enum, a line of this
     * Object type, or a built-in type.
     */
    of?: string;
    values?: (string | Range)[];
    /** The Enum that the name of a `<name>` option comes from. */
    names?: string;
    maxDepth?: boolean;
    /**
     * Where a section takes options from, beside its own `keys`: the path of another
     * section from its Schema on (`item.Attributes.All`), `self` for the whole Schema
     * that holds the section, or `mobvariables` for the mob's own variables.
     */
    extends?: string;
    /** The section's own options, or those of each entry of `sections`. */
    keys?: SchemaDataset;
    /** What each line is made of, in order. */
    parts?: SchemaOption[];
    /** The Trigger types that the lines of a `list` of mechanics run on. */
    triggers?: string[];
}

export type SchemaDataset = Record<string, SchemaOption>;

/** The Object types that the lines of a list can be of. */
export const lineObjectTypes = [
    'mechanic',
    'condition',
    'aigoal',
    'aitarget',
    'consumeeffect',
] as const;
export type LineObjectType = (typeof lineObjectTypes)[number];
