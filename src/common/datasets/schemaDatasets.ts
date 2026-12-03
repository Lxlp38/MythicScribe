import * as vscode from 'vscode';
import { HangingObject } from '@common/utils/HangingObject';

import { getKeySchema, keyAliases, Schema } from '../objectInfos';
import { getLogger } from '../providers/loggerProvider';
import { atlasDataNode } from './AtlasNode';
import { convertSchema, SchemaSources } from './schemaConversion';
import { ScribeCloneableFile } from './ScribeCloneableFile';
import { getScribeEnumHandler } from './ScribeEnum';
import { AtlasFileNodeImpl } from './types/AtlasNode';
import { LineObjectType, SchemaDataset } from './types/Schema';

const SCHEMAS_FOLDER = 'schemas';

/** Set when the extension starts: the nodes it needs use the Schemas themselves. */
export const mobVariables = new HangingObject<() => Schema>();

const schemas = new Map<string, Schema>();
const lineKeys = new Map<string, string[]>();

const sources: SchemaSources = {
    getSchema,
    getEnum: (name) => getScribeEnumHandler().getEnum(name)?.getDataset(),
    getMobVariables: () => mobVariables.value(),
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

export function setSchema(name: string, data: SchemaDataset): void {
    const schema = getSchema(name);
    for (const key of Object.keys(schema)) {
        delete schema[key];
    }
    Object.assign(schema, convertSchema(name, data, sources));
    for (const lines of ['mechanic', 'condition', 'aigoal', 'aitarget'] as const) {
        replaceArray(getLineKeys(name, lines), [...findLineKeys(schema, lines)]);
    }
}

function findLineKeys(schema: Schema, lines: LineObjectType, found = new Set<string>()) {
    for (const [key, element] of Object.entries(schema)) {
        if (element.lines === lines) {
            found.add(key);
        }
        // What a section extends is found where it is, and may lead back here.
        if ('keys' in element && element.keys && typeof element.keys !== 'function') {
            findLineKeys(getKeySchema(element.keys), lines, found);
        }
    }
    return found;
}

function replaceArray<T>(array: T[], values: T[]): void {
    array.splice(0, array.length, ...values);
}

/** The name of a Schema: its path below the folder of the Schemas. */
function getSchemaName(file: AtlasFileNodeImpl): string {
    const path = file.path.split('/');
    return path
        .slice(path.indexOf(SCHEMAS_FOLDER) + 1)
        .join('/')
        .replace(/\.json$/, '');
}

export async function loadSchemaDatasets(context: vscode.ExtensionContext): Promise<void> {
    const files = atlasDataNode.getNode(SCHEMAS_FOLDER)?.getFiles() ?? [];
    await Promise.all(
        files.map(async (file) => {
            const name = getSchemaName(file);
            try {
                const data = await new ScribeCloneableFile<SchemaDataset>(context, file).get();
                setSchema(name, data as unknown as SchemaDataset);
            } catch (error) {
                getLogger().error(error, `Failed to load the Schema ${name}`);
            }
        })
    );
    getLogger().debug(`Loaded ${files.length} Schemas`);
}

export async function loadKeyAliases(context: vscode.ExtensionContext): Promise<void> {
    const file = atlasDataNode.getNode('meta/keyaliases.json');
    if (!(file instanceof AtlasFileNodeImpl)) {
        return;
    }
    const data = await new ScribeCloneableFile(context, file).get();
    for (const [name, keys] of Object.entries(data as unknown as Record<string, string[]>)) {
        if (name in keyAliases) {
            replaceArray(keyAliases[name as keyof typeof keyAliases], keys);
        }
    }
}
