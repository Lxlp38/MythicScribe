import { HangingObject } from '@core/utils/HangingObject';

import { type FileType } from '../fileTypes';
import {
    getKeySchema,
    Schema,
    SchemaContext,
    SchemaElement,
    SchemaElementSpecialKeys,
    SchemaElementTypes,
} from '../objectInfos';
import { getLogger } from '../log';
import { type BuiltInDatasets, SCHEMAS_FOLDER, schemaName } from './publishedDatasets';
import { convertSchema, SchemaSources } from './schemaConversion';
import { getScribeEnumHandler } from './ScribeEnum';
import { LineObjectType, lineObjectTypes, SchemaDataset } from './types/Schema';

/** Set when the extension starts: the nodes it needs use the Schemas themselves. */
export const mobVariables = new HangingObject<(context?: SchemaContext) => Schema>();

const schemas = new Map<string, Schema>();
const lineKeys = new Map<string, string[]>();
const triggerTypes = new Map<string, Map<string, string[]>>();
const wholeFileSchemas = new WeakSet<Schema>();

const sources: SchemaSources = {
    getSchema,
    getEnum: (name) => getScribeEnumHandler().getEnum(name)?.getDataset(),
    getMobVariables: (context) => mobVariables.value(context),
};

/**
 * A Schema by its name, such as `mob` or `config/config-mobs`. It is always the same
 * object, which is empty until the Datasets load, so it can be kept.
 */
export function getSchema(name: string): Schema {
    let schema = schemas.get(name);
    if (!schema) {
        schema = {};
        schemas.set(name, schema);
    }
    return schema;
}

/** The Schema of a file type, or undefined if it has none. */
export function getFileSchema(
    type: string,
    { schema: name, sections, wholeFile }: FileType
): Schema | undefined {
    if (!name && !sections) {
        return undefined;
    }
    const schema = getSchema(name ?? type);
    for (const [key, entry] of Object.entries(sections ?? {})) {
        schema[key] = {
            type: SchemaElementTypes.KEY,
            description: '',
            keys: {
                [SchemaElementSpecialKeys.WILDKEY]: {
                    type: SchemaElementTypes.KEY,
                    display: 'New Entry',
                    description: '',
                    keys: getSchema(entry),
                },
            },
        };
    }
    if (wholeFile) {
        wholeFileSchemas.add(schema);
    }
    return schema;
}

/** Whether the Schema is that of a whole file, not of each of its top-level keys. */
export function isWholeFile(schema: Schema): boolean {
    return wholeFileSchemas.has(schema);
}

/**
 * The keys of a Schema whose lines run on Triggers -> the types of those. It is always
 * the same object too.
 */
export function getTriggerTypes(name: string): Map<string, string[]> {
    let types = triggerTypes.get(name);
    if (!types) {
        types = new Map();
        triggerTypes.set(name, types);
    }
    return types;
}

/**
 * The keys of a Schema that hold lines of an Object type, such as `Conditions`. Like
 * the Schema, it is always the same object.
 */
export function getLineKeys(name: string, lines: LineObjectType): string[] {
    const id = `${name}:${lines}`;
    let keys = lineKeys.get(id);
    if (!keys) {
        keys = [];
        lineKeys.set(id, keys);
    }
    return keys;
}

function setSchema(name: string, data: SchemaDataset): void {
    const schema = getSchema(name);
    for (const key of Object.keys(schema)) {
        delete schema[key];
    }
    Object.assign(schema, convertSchema(name, data, sources));
}

/** Finds the keys of lines in every Schema, some of which hold others. */
function updateLineKeys(): void {
    for (const [name, schema] of schemas) {
        const found = flattenSchema(schema);
        for (const lines of lineObjectTypes) {
            const keys = found.filter(([, element]) => element.lines === lines);
            replaceArray(getLineKeys(name, lines), [...new Set(keys.map(([key]) => key))]);
        }
        const types = getTriggerTypes(name);
        types.clear();
        for (const [key, { triggers }] of found) {
            if (triggers) {
                types.set(key, [...(types.get(key) ?? []), ...triggers]);
            }
        }
    }
}

function flattenSchema(schema: Schema): [string, SchemaElement][] {
    return Object.entries(schema).flatMap(([key, element]): [string, SchemaElement][] => {
        // What a section extends is found where it is, and may lead back here.
        const keys = 'keys' in element && element.keys ? element.keys : {};
        const inner = typeof keys === 'function' ? [] : flattenSchema(getKeySchema(keys));
        return [[key, element], ...inner];
    });
}

function replaceArray<T>(array: T[], values: T[]): void {
    array.splice(0, array.length, ...values);
}

/** A Schema file of the Datasets, read. */
export interface SchemaFile {
    name: string;
    data: SchemaDataset;
}

export function readSchemaDatasets(datasets: BuiltInDatasets): SchemaFile[] {
    return datasets.pathsIn(SCHEMAS_FOLDER).map((path) => ({
        name: schemaName(path),
        data: datasets.object<SchemaDataset>(path),
    }));
}

/**
 * The Schemas with those of the Custom datasets merged in, by Option: a Custom option replaces
 * the whole built-in one of its key, and adds itself beside the others; a Schema of a new name is
 * added. A Custom option at the key of a built-in Alias is its own option, as a key of a section
 * wins over an Alias (`withAliases` in `schemaConversion.ts`).
 */
export function withCustomSchemas(builtIn: SchemaFile[], custom: SchemaFile[]): SchemaFile[] {
    const merged = new Map(builtIn.map(({ name, data }) => [name, data]));
    for (const { name, data } of custom) {
        merged.set(name, { ...merged.get(name), ...data });
    }
    return [...merged].map(([name, data]) => ({ name, data }));
}

/** The names of the Schemas that the Datasets in use have. */
let loadedSchemas = new Set<string>();

/**
 * Puts the Schemas of a new set of Datasets in use: a Schema that the old set had and the new
 * one lacks is emptied. The Enums of the new set are in use already.
 */
export function setSchemaDatasets(files: SchemaFile[]): void {
    const names = new Set(files.map(({ name }) => name));
    for (const name of loadedSchemas) {
        if (!names.has(name)) {
            setSchema(name, {});
        }
    }
    loadedSchemas = names;
    for (const { name, data } of files) {
        try {
            setSchema(name, data);
        } catch (error) {
            getLogger().error(error, `Failed to load the Schema ${name}`);
        }
    }
    updateLineKeys();
    getLogger().debug(`Loaded ${files.length} Schemas`);
}
