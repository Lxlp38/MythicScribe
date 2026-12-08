// The types are generated from `datasets-v3.shape.json`, the Dataset shape: see `generated.ts`.
import type { SchemaElement } from './generated';

export type { SchemaDataset } from './generated';

/** An option of a Schema, or a part of its lines. */
export type SchemaOption = SchemaElement;

/** The Object types that the lines of a list can be of. */
export const lineObjectTypes = [
    'mechanic',
    'condition',
    'aigoal',
    'aitarget',
    'consumeeffect',
] as const;
export type LineObjectType = (typeof lineObjectTypes)[number];
