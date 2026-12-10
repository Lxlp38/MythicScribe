/**
 * The Composed Enums: Enums whose values the extension gathers from the user's files and the
 * other Datasets. A Dataset at `composed/<name>.json` says what each is made of, in parts; this
 * module knows how to read each of the five sources of a part. See "Composed Enum" in
 * `GLOSSARY.md`.
 */
import { isNodeKind, type NodeKind } from '@core/fileType';
import { getLogger } from '@core/log';

import { getListedValues } from './attributeValues';
import { type BuiltInDatasets, COMPOSED_ENUMS_FOLDER, datasetName } from './publishedDatasets';
import { getSchema } from './schemaDatasets';
import { AbstractScribeEnum, getScribeEnumHandler, type ScribeEnumHandlerImpl } from './ScribeEnum';
import { ScribeMechanicHandler } from './ScribeMechanic';
import type {
    ComposedEnum,
    ComposedEnumPart,
    EnumDatasetValue,
    NodesPart,
    NodesWhere,
} from './types/Enum';

/**
 * What the parts of `nodes` read of a Node, a `MythicNode`: named so here, as the Nodes import
 * the Links, which import this module.
 */
interface NodeOfFile {
    type: NodeKind;
    description: { text: string };
    /** The value of a top-level option, its own or that of its nearest template that sets it. */
    templatedOption(option: string, nodes: NodeLookup): string | undefined;
}

/** Finds a Node by its kind and name, such as the document store. */
interface NodeLookup {
    getNode(type: NodeKind, name: string): NodeOfFile | undefined;
}

/** The Nodes found in files, as the parts of `nodes` read them: the document store. */
export interface NodesInFiles extends NodeLookup {
    /** The Nodes of the kind by name: the first of each name. */
    namedNodesOf(type: NodeKind): Map<string, NodeOfFile>;
}

const noNodes: NodesInFiles = {
    getNode: () => undefined,
    namedNodesOf: () => new Map(),
};

/** The store whose Nodes the parts of `nodes` list. Until it is set, none. */
let nodesInFiles: NodesInFiles = noNodes;

/** Sets the store whose Nodes the parts of `nodes` list: the extension's. */
export function setNodesInFiles(store: NodesInFiles): void {
    nodesInFiles = store;
}

/** A Composed Enum of a Dataset, by its name. */
export interface ComposedEnumFile {
    name: string;
    recipe: ComposedEnum;
}

/** The Composed Enums of the built-in Datasets. */
export function readComposedEnums(datasets: BuiltInDatasets): ComposedEnumFile[] {
    return datasets.pathsIn(COMPOSED_ENUMS_FOLDER).map((path) => ({
        name: datasetName(path),
        recipe: datasets.object<ComposedEnum>(path),
    }));
}

/** The Composed Enums whose values are being gathered: one that names itself gives no more. */
const gathering = new Set<ComposedScribeEnum>();

class ComposedScribeEnum extends AbstractScribeEnum {
    constructor(
        identifier: string,
        readonly parts: ComposedEnumPart[],
        private readonly handler: ScribeEnumHandlerImpl
    ) {
        super({ identifier, path: '' });
    }

    /** Its values now: the Nodes change as the files do. A later part wins over an earlier one. */
    override getDataset(): Map<string, EnumDatasetValue> {
        if (gathering.has(this)) {
            return new Map();
        }
        gathering.add(this);
        try {
            const values = new Map<string, EnumDatasetValue>();
            for (const part of this.parts) {
                for (const [value, about] of valuesOf(part, this.handler)) {
                    values.set((part.prefix ?? '') + value, about);
                }
            }
            return values;
        } finally {
            gathering.delete(this);
        }
    }
}

/**
 * Adds the Composed Enums to the Enums: those of a Custom dataset after the built-in ones. One at
 * a name that a Composed Enum has already adds its parts to it; one at the name of another Enum
 * is left out.
 */
export function addComposedEnums(handler: ScribeEnumHandlerImpl, files: ComposedEnumFile[]): void {
    for (const { name, recipe } of files) {
        const identifier = name.toLowerCase();
        const parts = Array.isArray(recipe.parts) ? recipe.parts : [];
        const existing = handler.getEnum(identifier);
        if (existing instanceof ComposedScribeEnum) {
            existing.parts.push(...parts);
        } else if (existing) {
            getLogger().warn(`The Composed Enum ${name} has the name of another Enum: left out`);
        } else {
            handler.enums.set(identifier, new ComposedScribeEnum(identifier, [...parts], handler));
        }
    }
}

/** The values that a part gives, before its prefix. */
function valuesOf(
    part: ComposedEnumPart,
    handler: ScribeEnumHandlerImpl
): Map<string, EnumDatasetValue> {
    switch (part.source) {
        case 'nodes':
            return nodesOf(part.fileType, part.where);
        case 'enum':
            return handler.getEnum(part.enum)?.getDataset() ?? new Map();
        case 'objects':
            return mechanicNamesOf(part.objectType);
        case 'options':
            return optionsOf(part.schema);
        case 'values':
            return new Map(
                getListedValues({ values: part.values }).map((value) => [
                    value,
                    { description: '' },
                ])
            );
        default:
            return new Map();
    }
}

function nodesOf(fileType: string, where: NodesWhere | undefined): Map<string, EnumDatasetValue> {
    const values = new Map<string, EnumDatasetValue>();
    if (!isNodeKind(fileType)) {
        return values;
    }
    for (const [name, node] of nodesInFiles.namedNodesOf(fileType)) {
        if (!where || meets(node, where, nodesInFiles)) {
            values.set(name, { description: node.description.text || '' });
        }
    }
    return values;
}

/** Whether a Node, or the nearest of its templates that sets the option, has its value. */
function meets(node: NodeOfFile, where: NodesWhere, nodes: NodeLookup): boolean {
    const value = node.templatedOption(where.option, nodes);
    return value !== undefined && value.toLowerCase() === String(where.value).toLowerCase();
}

/** Every name of every Mechanic of the Object type of the folder. */
function mechanicNamesOf(objectType: string): Map<string, EnumDatasetValue> {
    const values = new Map<string, EnumDatasetValue>();
    const registry = Object.values(ScribeMechanicHandler.registry).find(
        ({ folder }) => folder === objectType
    );
    for (const mechanic of registry?.getMechanics() ?? []) {
        for (const name of mechanic.name) {
            values.set(name, { description: mechanic.description ?? undefined });
        }
    }
    return values;
}

/** The top-level options of a Schema. An Alias is not one: only its option is. */
function optionsOf(schema: string): Map<string, EnumDatasetValue> {
    const values = new Map<string, EnumDatasetValue>();
    for (const [key, option] of Object.entries(getSchema(schema))) {
        if (!option.aliasOf) {
            values.set(key, { description: option.description });
        }
    }
    return values;
}

// --- What the Links and the Nodes need of them ---

/** A kind of Node that an Enum draws from, with what comes before each name. */
export interface NodeSource {
    kind: NodeKind;
    prefix: string;
}

/**
 * The kinds of Node whose names an Enum of the Enums in use holds, each with its prefix, in the
 * order of its parts: those of its `nodes` parts, and those of the Enums its `enum` parts name.
 * An Enum that is not composed holds names of the kind of Node it is named after, if any: the
 * Enum `enchantment` lists the Built-in names of the kind `enchantment`.
 */
export function nodeSourcesOf(identifier: string): NodeSource[] {
    const sources: NodeSource[] = [];
    const add = (kind: NodeKind, prefix: string) => {
        if (!sources.some((source) => source.kind === kind && source.prefix === prefix)) {
            sources.push({ kind, prefix });
        }
    };
    const visit = (name: string, prefix: string, seen: Set<string>) => {
        const key = name.toLowerCase();
        const found = getScribeEnumHandler().getEnum(key);
        if (!(found instanceof ComposedScribeEnum)) {
            if (isNodeKind(key)) {
                add(key, prefix);
            }
            return;
        }
        if (seen.has(key)) {
            return;
        }
        seen.add(key);
        for (const part of found.parts) {
            const before = prefix + (part.prefix ?? '');
            if (part.source === 'nodes' && isNodeKind(part.fileType)) {
                add(part.fileType, before);
            } else if (part.source === 'enum') {
                visit(part.enum, before, seen);
            }
        }
    };
    visit(identifier, '', new Set());
    return sources;
}

/** Each `nodes` part of the Composed Enums in use, with the name of its Enum. */
function nodesParts(): { enumName: string; part: NodesPart }[] {
    return [...getScribeEnumHandler().enums.values()].flatMap((found) =>
        found instanceof ComposedScribeEnum
            ? found.parts.flatMap((part) =>
                  part.source === 'nodes' ? [{ enumName: found.identifier, part }] : []
              )
            : []
    );
}

/**
 * The top-level options that the Composed Enums in use ask of a Node of a kind (`where`), which
 * reading a file keeps: `Spell` of a metaskill, `Type` of an item.
 */
export function optionsAskedOf(kind: NodeKind): string[] {
    return [
        ...new Set(
            nodesParts()
                .filter(({ part }) => part.fileType === kind && part.where)
                .map(({ part }) => part.where!.option)
        ),
    ];
}

/** Whether the Composed Enum of the name, in use, holds the Node by one of its `nodes` parts. */
export function composedEnumHolds(enumName: string, node: NodeOfFile, nodes: NodeLookup): boolean {
    return nodesParts().some(
        ({ enumName: name, part }) =>
            name === enumName.toLowerCase() &&
            part.fileType === node.type &&
            (!part.where || meets(node, part.where, nodes))
    );
}
