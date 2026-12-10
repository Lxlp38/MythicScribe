// The only code that knows the old shape of the Datasets, which custom datasets can have.

import { readEnumText } from './attributeValues';
import { Attribute, TypeWord } from './types/Attribute';
import { Enum, EnumDatasetValue } from './types/Enum';
import { Mechanic } from './types/Mechanic';

interface LegacyAttribute {
    name: string[];
    /** The Java class. */
    type?: string | null;
    /** An Enum's name, or the values themselves (`A,B`). */
    enum?: string;
    list?: boolean;
    description: string | null;
    link?: string;
    default_value: string | null;
    inheritable?: boolean;
}

/**
 * The Java classes that say clearly what a value is, the same as in MythicChecker: the type of an
 * old-shape Attribute, which has only its class. The new shape writes the type itself.
 */
const classesOfTypes: Partial<Record<TypeWord, string[]>> = {
    boolean: ['Boolean', 'PlaceholderBoolean'],
    string: ['String', 'PlaceholderString', 'VariableScopedName'],
    integer: ['Integer', 'Long', 'PlaceholderInteger', 'PlaceholderLong'],
    float: ['Float', 'Double', 'PlaceholderFloat', 'PlaceholderDouble'],
    vector: ['PlaceholderVector'],
    list: ['StringList', 'LocationList'],
};
const typeOfClass = new Map(
    Object.entries(classesOfTypes).flatMap(([type, classes]) =>
        classes.map((name) => [name, type as TypeWord])
    )
);

type WithLegacyAttributes<T> = Omit<T, 'attributes'> & { attributes?: LegacyAttribute[] };

export type LegacyMechanic = WithLegacyAttributes<Mechanic>;
export type LegacyEnum = Record<string, WithLegacyAttributes<EnumDatasetValue>>;

export function readLegacyMechanics(mechanics: LegacyMechanic[]): Mechanic[] {
    return mechanics.map((mechanic) => ({
        ...mechanic,
        attributes: (mechanic.attributes ?? []).map(readLegacyAttribute),
    }));
}

export function readLegacyEnum(values: LegacyEnum): Enum {
    return Object.fromEntries(
        Object.entries(values).map(([key, value]) => {
            if (!value?.attributes) {
                return [key, value as EnumDatasetValue];
            }
            return [key, { ...value, attributes: value.attributes.map(readLegacyAttribute) }];
        })
    );
}

function readLegacyAttribute(legacy: LegacyAttribute): Attribute {
    const { type: codeType, enum: enumText, list, ...rest } = legacy;
    return {
        ...rest,
        ...readType(codeType, enumText, list),
        ...(codeType ? { codeType } : {}),
    };
}

function readType(
    codeType: string | null | undefined,
    enumText: string | undefined,
    list: boolean | undefined
): Pick<Attribute, 'type' | 'enum' | 'of' | 'values'> {
    const said = readEnumText(enumText ?? '');
    if (list) {
        return said.enum
            ? { type: 'list', of: said.enum }
            : { type: 'list', ...(said.values ? { values: said.values } : {}) };
    }
    if (said.type) {
        return said;
    }
    const type = typeOfClass.get(codeType ?? '');
    return type ? { type } : {};
}
