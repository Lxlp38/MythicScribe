import { getLogger } from '../providers/loggerProvider';
import { Attribute, Range } from './types/Attribute';

/** A range with more values than this is not written out. */
const MAX_VALUES = 20000;

/** The values that an Attribute lists itself, with each range written out. */
export function getListedValues(attribute: Attribute): string[] {
    const isVector = attribute.type === 'vector';
    return (attribute.values ?? []).flatMap((value) =>
        typeof value === 'string' ? [value] : writeRangeOut(value, isVector)
    );
}

/** Names the list of values. It has a comma, so it is never the name of an Enum. */
export function getListedValuesKey(attribute: Attribute): string {
    const values = attribute.values ?? [];
    if (values.some((value) => typeof value !== 'string' || value.includes(','))) {
        return `${attribute.type},${JSON.stringify(values)}`;
    }
    return (values.length > 1 ? values : [...values, ...values]).join(',');
}

function writeRangeOut(range: Range, isVector: boolean): string[] {
    // The small number makes up for the rounding of decimal steps.
    const count = Math.floor((range.to - range.from) / range.step + 1e-9) + 1;
    const total = isVector ? count ** 3 : count;
    if (!(range.step > 0 && count > 0 && total <= MAX_VALUES)) {
        getLogger().warn(`Ignored a range of values: ${JSON.stringify(range)}`);
        return [];
    }
    const numbers = Array.from({ length: count }, (_, index) => {
        const number = range.from + index * range.step;
        return range.decimals === undefined
            ? String(Number(number.toPrecision(12)))
            : number.toFixed(range.decimals);
    });
    if (!isVector) {
        return numbers;
    }
    return numbers.flatMap((x) => numbers.flatMap((y) => numbers.map((z) => `${x},${y},${z}`)));
}

/**
 * Reads an Enum written as text: its name, or the values with commas between them.
 * The old Datasets and the comments of Metaskills write it so.
 */
export function readEnumText(text: string): Pick<Attribute, 'type' | 'enum' | 'values'> {
    if (!text) {
        return {};
    }
    if (text.includes(',')) {
        return { type: 'enum', values: [...new Set(text.split(','))] };
    }
    return { type: 'enum', enum: text.toLowerCase() };
}
