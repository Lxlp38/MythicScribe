import { getLogger } from '../providers/loggerProvider';
import { Attribute, Range, TypeWord } from './types/Attribute';

/** The Java classes that say clearly what a value is. The same as in MythicChecker. */
const classesOfTypes: Partial<Record<TypeWord, string[]>> = {
    boolean: ['Boolean', 'PlaceholderBoolean'],
    string: ['String', 'PlaceholderString', 'VariableScopedName'],
    integer: ['Integer', 'Long', 'PlaceholderInteger', 'PlaceholderLong'],
    float: ['Float', 'Double', 'PlaceholderFloat', 'PlaceholderDouble'],
    vector: ['PlaceholderVector'],
    list: ['StringList', 'LocationList'],
};
export const typeOfClass = new Map(
    Object.entries(classesOfTypes).flatMap(([type, classes]) =>
        classes.map((name) => [name, type as TypeWord])
    )
);

/** A range with more values than this is not written out. */
const MAX_VALUES = 20000;

/** Whether an Attribute is a boolean, by its type or by its Java class. */
export function isBoolean(attribute: Attribute): boolean {
    return attribute.type === 'boolean' || typeOfClass.get(attribute.codeType ?? '') === 'boolean';
}

/** The values that an Attribute or an option lists itself, with each range written out. */
export function getListedValues(attribute: Pick<Attribute, 'type' | 'values'>): string[] {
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
        // Rounding can leave a very small number where 0 should be.
        const sum = range.from + index * range.step;
        const number = Math.abs(sum) < range.step * 1e-6 ? 0 : sum;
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
