// The types are generated from `datasets-v3.shape.json`, the Dataset shape: see `generated.ts`.
import type { EnumDatasetValue, SoundValue } from './generated';

export type {
    ComposedEnum,
    ComposedEnumPart,
    Enum,
    EnumDatasetValue,
    NodesPart,
    NodesWhere,
    SoundValue,
} from './generated';

/**
 * Whether a value of the `sound` Enum declares its sound files. A custom Dataset can add a
 * value without them.
 */
export function isSoundValue(value: EnumDatasetValue | undefined): value is SoundValue {
    return value !== undefined && 'sounds' in value && Array.isArray(value.sounds);
}
