import {
    getKeySchema,
    Schema,
    SchemaContext,
    SchemaElement,
    SchemaKeys,
    SchemaElementSpecialKeys,
    SchemaElementTypes,
} from '../objectInfos';
import { getLogger } from '../log';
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
            schema[key] = option.aliases?.length
                ? { ...element, aliases: option.aliases }
                : element;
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
    return withAliases(schema);
}

/**
 * The options of a section with their Aliases: each one a key with the element of its
 * option. A key that the section has of its own wins over an Alias, and the option no
 * longer lists that Alias.
 */
function withAliases(schema: Schema): Schema {
    for (const [key, element] of Object.entries(schema)) {
        if (!element.aliases) {
            continue;
        }
        const { aliases, ...option } = element;
        const free = aliases.filter((alias) => !Object.hasOwn(schema, alias));
        for (const alias of free) {
            schema[alias] = { ...option, aliasOf: key } as SchemaElement;
        }
        schema[key] = (free.length > 0 ? { ...option, aliases: free } : option) as SchemaElement;
    }
    return schema;
}

/** The options of a section, without their Aliases. */
function withoutAliases(schema: Schema): Schema {
    return Object.fromEntries(
        Object.entries(schema).filter(([, element]) => !element.aliasOf)
    ) as Schema;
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
        ...(option.template ? { template: true } : {}),
        ...(option.unique ? { unique: true } : {}),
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
    // The Aliases are those of the options that the section ends up with: the own ones
    // win over those of the section it extends, Aliases included.
    return (context?: SchemaContext) =>
        withAliases({
            ...withoutAliases(findExtended(schema, reference, sources, context)),
            ...withoutAliases(own),
        });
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
