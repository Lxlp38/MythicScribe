import {
    getKeySchema,
    Schema,
    SchemaContext,
    SchemaElement,
    SchemaKeys,
    SchemaElementSpecialKeys,
    SchemaElementTypes,
} from '../objectInfos';
import { getLogger } from '../providers/loggerProvider';
import { getListedValues } from './attributeValues';
import type { EnumDatasetValue } from './types/Enum';
import { TypeWord } from './types/Attribute';
import { LineObjectType, lineObjectTypes, SchemaDataset, SchemaOption } from './types/Schema';

/** What a Schema needs that its file does not have. */
export interface SchemaSources {
    /** Another Schema, for what a section extends. */
    getSchema: (name: string) => Schema;
    getEnum: (name: string) => Map<string, EnumDatasetValue> | undefined;
    /** The variables of the mob that the context names, in the document it is asked in. */
    getMobVariables: (context?: SchemaContext) => Schema;
}

/** The name of an option that stands for any name the user chooses. */
const ANY_NAME = '<name>';

const simpleTypes: Partial<Record<TypeWord, SchemaElementTypes>> = {
    boolean: SchemaElementTypes.BOOLEAN,
    string: SchemaElementTypes.STRING,
    integer: SchemaElementTypes.INTEGER,
    float: SchemaElementTypes.FLOAT,
    vector: SchemaElementTypes.VECTOR,
    rgb: SchemaElementTypes.RGB,
    map: SchemaElementTypes.KEY_LIST,
};

/** Turns a Schema Dataset into the shape that completions and hovers read. */
export function convertSchema(name: string, data: SchemaDataset, sources: SchemaSources): Schema {
    const schema: Schema = {};
    for (const [key, option] of Object.entries(data)) {
        const element = convertOption(name, option, sources);
        if (key !== ANY_NAME) {
            schema[key] = element;
            continue;
        }
        const special = Object.assign(element, { display: option.display ?? 'New Key' });
        if (option.names) {
            const names = option.names;
            schema[SchemaElementSpecialKeys.ARRAYKEY] = Object.assign(special, {
                possibleKeyValues: () => sources.getEnum(names) ?? new Map(),
            });
        } else {
            schema[SchemaElementSpecialKeys.WILDKEY] =
                special as Schema[SchemaElementSpecialKeys.WILDKEY];
        }
    }
    addAliases(schema, data);
    return schema;
}

/**
 * Each Alias of an option is a key of the section, with the option's element. A key that
 * the section has of its own wins over an Alias.
 */
function addAliases(schema: Schema, data: SchemaDataset): void {
    for (const [key, { aliases }] of Object.entries(data)) {
        if (key === ANY_NAME || !aliases?.length) {
            continue;
        }
        const element = schema[key];
        for (const alias of aliases) {
            if (!Object.hasOwn(schema, alias)) {
                schema[alias] = { ...element, aliasOf: key };
            }
        }
        schema[key] = { ...element, aliases };
    }
}

function convertOption(
    schema: string,
    option: SchemaOption,
    sources: SchemaSources
): SchemaElement {
    const values = getListedValues({ type: option.type, values: option.values });
    const base = {
        description: option.description,
        link: option.link,
        plugin: option.plugin,
        display: option.display,
        ...(option.default !== undefined ? { default: option.default } : {}),
        ...(option.triggers ? { triggers: option.triggers } : {}),
        ...(values.length > 0 ? { values } : {}),
    };
    return { ...base, ...typeOf(schema, option, sources) } as SchemaElement;
}

function typeOf(schema: string, option: SchemaOption, sources: SchemaSources): object {
    switch (option.type) {
        case 'enum':
            return option.enum
                ? { type: SchemaElementTypes.ENUM, dataset: option.enum }
                : // Its values are listed, so it needs no Enum.
                  { type: SchemaElementTypes.STRING };
        case 'section':
            return {
                type: SchemaElementTypes.KEY,
                keys: keysOf(schema, option, sources),
                ...(option.maxDepth ? { maxDepth: true } : {}),
            };
        case 'sections':
            return { type: SchemaElementTypes.LIST, keys: keysOf(schema, option, sources) };
        case 'list':
            return {
                type: SchemaElementTypes.LIST,
                ...elementsOf(option),
                ...(option.keys ? { keys: keysOf(schema, option, sources) } : {}),
                ...partsOf(schema, option, sources),
            };
        case 'csv':
            return { type: SchemaElementTypes.CSV, ...elementsOf(option) };
        case 'tuple':
            return option.parts
                ? { type: SchemaElementTypes.ENTRY_LIST, ...partsOf(schema, option, sources) }
                : { type: SchemaElementTypes.STRING };
        default:
            return { type: simpleTypes[option.type] ?? SchemaElementTypes.STRING };
    }
}

/** What each element of a list is. */
function elementsOf({ of }: SchemaOption) {
    if (!of) {
        return {};
    }
    if ((lineObjectTypes as readonly string[]).includes(of)) {
        return { lines: of as LineObjectType };
    }
    if (of === 'boolean') {
        return { values: ['true', 'false'] };
    }
    return of in simpleTypes ? {} : { dataset: of };
}

function partsOf(
    schema: string,
    option: SchemaOption,
    sources: SchemaSources
): { entries?: SchemaElement[] } {
    return option.parts
        ? { entries: option.parts.map((part) => convertOption(schema, part, sources)) }
        : {};
}

function keysOf(schema: string, option: SchemaOption, sources: SchemaSources): SchemaKeys {
    const own = convertSchema(schema, option.keys ?? {}, sources);
    const reference = option.extends;
    if (reference === undefined) {
        return own;
    }
    return (context?: SchemaContext) => {
        const extended = findExtended(schema, reference, sources, context);
        return { ...extended, ...withoutAliasesOf(own, extended) };
    };
}

/** The options of a section, but its Aliases that name a key of the section it extends. */
function withoutAliasesOf(own: Schema, extended: Schema): Schema {
    return Object.fromEntries(
        Object.entries(own).filter(
            ([key, element]) => !element.aliasOf || !Object.hasOwn(extended, key)
        )
    ) as Schema;
}

/** The options of the section that another one in `schema` extends. */
function findExtended(
    schema: string,
    reference: string,
    sources: SchemaSources,
    context?: SchemaContext
): Schema {
    if (reference === 'mobvariables') {
        return sources.getMobVariables(context);
    }
    if (reference === 'self') {
        return sources.getSchema(schema);
    }
    const [owner, ...path] = reference.split('.');
    let found = sources.getSchema(owner);
    for (const step of path) {
        const element: SchemaElement | undefined =
            found[step === ANY_NAME ? SchemaElementSpecialKeys.WILDKEY : step];
        if (!element || !('keys' in element) || !element.keys) {
            getLogger().debug(`Schema ${schema} extends ${reference}, which does not exist`);
            return {};
        }
        found = getKeySchema(element.keys);
    }
    return found;
}
