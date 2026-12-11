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
export interface NodeLookup {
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

/**
 * What `read` gives, with the item on the path while it reads; `onLoop` if the item is already
 * on it. The guard of the walks through the `enum` parts, so that Enums that name each other end.
 */
function unlessOnPath<Item, Result>(
    path: Set<Item>,
    item: Item,
    onLoop: Result,
    read: () => Result
): Result {
    if (path.has(item)) {
        return onLoop;
    }
    path.add(item);
    try {
        return read();
    } finally {
        path.delete(item);
    }
}

/**
 * A part of the code's own, which no Dataset writes: the values of a Custom dataset's Enum at the
 * name of the Composed Enum, each with its description.
 */
interface CustomEnumPart {
    source: 'custom';
    values: Map<string, EnumDatasetValue>;
    prefix?: undefined;
}

/** A part of a Composed Enum: one that a Dataset at `composed/` writes, or a Custom Enum. */
type Part = ComposedEnumPart | CustomEnumPart;

/** The Composed Enums whose values are being gathered: one that names itself gives no more. */
const gathering = new Set<ComposedScribeEnum>();

class ComposedScribeEnum extends AbstractScribeEnum {
    constructor(
        identifier: string,
        readonly parts: Part[],
        readonly handler: ScribeEnumHandlerImpl
    ) {
        super({ identifier, path: '' });
    }

    /** Its values now: the Nodes change as the files do. A later part wins over an earlier one. */
    override getDataset(): Map<string, EnumDatasetValue> {
        return unlessOnPath(gathering, this, new Map<string, EnumDatasetValue>(), () => {
            const values = new Map<string, EnumDatasetValue>();
            for (const part of this.parts) {
                for (const [value, about] of valuesOf(part, this.handler)) {
                    values.set((part.prefix ?? '') + value, about);
                }
            }
            return values;
        });
    }

    /**
     * Adds the values of a Custom dataset's Enum of its name, as `addEnum` does: they join it as a
     * part after the parts it has, so they win over the values they share.
     */
    override expandDataset(values: Map<string, EnumDatasetValue>): void {
        this.parts.push({ source: 'custom', values });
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
function valuesOf(part: Part, handler: ScribeEnumHandlerImpl): Map<string, EnumDatasetValue> {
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
        case 'custom':
            return part.values;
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

/** Every name of every Mechanic of the Object type whose Mechanics are in the folder. */
function mechanicNamesOf(folder: string): Map<string, EnumDatasetValue> {
    const values = new Map<string, EnumDatasetValue>();
    const registry = Object.values(ScribeMechanicHandler.registry).find(
        (candidate) => candidate.folder === folder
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

/** A kind of Node that an Enum draws from, and whether it holds every Node of the kind. */
interface DrawnKind extends NodeSource {
    /** Its `nodes` part has no `where`. */
    every: boolean;
}

/**
 * The kinds of Node that an Enum of the Enums in use draws from, in the order of its parts: those
 * of its `nodes` parts, and those of the Enums its `enum` parts name, each after the prefixes on
 * the way. An Enum that is not composed, and a name that no Enum has, draw from nothing. An Enum
 * is read after each prefix that a path brings it, so one named twice draws after both; but once
 * only after the same prefix, which would draw the same again, so that Enums that each name the
 * next twice cost one reading each. A path stops at an Enum that is already on it, so Enums that
 * name each other end.
 */
function drawnKindsOf(identifier: string): DrawnKind[] {
    const drawn: DrawnKind[] = [];
    const read = new Set<string>();
    const onPath = new Set<string>();
    const visit = (name: string, prefix: string) => {
        const key = name.toLowerCase();
        const found = getScribeEnumHandler().getEnum(key);
        const afterPrefix = `${key}\n${prefix}`;
        if (!(found instanceof ComposedScribeEnum) || read.has(afterPrefix)) {
            return;
        }
        unlessOnPath(onPath, key, undefined, () => {
            read.add(afterPrefix);
            for (const part of found.parts) {
                const before = prefix + (part.prefix ?? '');
                if (part.source === 'nodes' && isNodeKind(part.fileType)) {
                    drawn.push({ kind: part.fileType, prefix: before, every: !part.where });
                } else if (part.source === 'enum') {
                    visit(part.enum, before);
                }
            }
        });
    };
    visit(identifier, '');
    return drawn;
}

/**
 * The kinds of Node whose names an Enum of the Enums in use holds, each with its prefix, in the
 * order of its parts (see {@link drawnKindsOf}).
 */
export function nodeSourcesOf(identifier: string): NodeSource[] {
    const sources: NodeSource[] = [];
    for (const { kind, prefix } of drawnKindsOf(identifier)) {
        if (!sources.some((source) => source.kind === kind && source.prefix === prefix)) {
            sources.push({ kind, prefix });
        }
    }
    return sources;
}

/**
 * Whether an Enum of the Enums in use holds every Node of the kind, with nothing before its name:
 * `metaskill` holds every metaskill, `spell` only those with `Spell: true`.
 */
export function drawsFromEveryNodeOf(identifier: string, kind: NodeKind): boolean {
    return drawnKindsOf(identifier).some(
        (drawn) => drawn.kind === kind && drawn.prefix === '' && drawn.every
    );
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
            name === enumName.toLowerCase() && partHoldsNode(part, node, nodes)
    );
}

/** Whether a `nodes` part holds the Node: one of its File type, with the option it asks for. */
function partHoldsNode(part: NodesPart, node: NodeOfFile, nodes: NodeLookup): boolean {
    return part.fileType === node.type && (!part.where || meets(node, part.where, nodes));
}

/**
 * Whether the Composed Enum of the name holds the word, its prefix and all, with the Nodes that
 * `nodes` finds: a Node by its name as written, any other value whatever its capital letters.
 * Undefined when no Composed Enum has the name. Only the parts that the word can be in are
 * read, and a Node is looked up by its name, so asking it of each word of a file costs no more
 * as the files hold more Nodes.
 */
export function composedEnumHoldsWord(
    identifier: string,
    word: string,
    nodes: NodeLookup
): boolean | undefined {
    const found = getScribeEnumHandler().getEnum(identifier);
    return found instanceof ComposedScribeEnum
        ? holdsWord(found, word, nodes, new Set())
        : undefined;
}

/**
 * Whether the Composed Enum holds the word. Each Composed Enum is asked of each word once
 * (`asked` keeps the pairs): asked again, it says no, as it is either still being asked, as an
 * Enum that names itself is, or has said no. As a prefix shortens the word, the asking ends.
 */
function holdsWord(
    composed: ComposedScribeEnum,
    word: string,
    nodes: NodeLookup,
    asked: Set<string>
): boolean {
    const pair = `${composed.identifier}\n${word}`;
    if (asked.has(pair)) {
        return false;
    }
    asked.add(pair);
    return composed.parts.some((part) => {
        const prefix = part.prefix ?? '';
        if (!word.startsWith(prefix)) {
            return false;
        }
        const value = word.substring(prefix.length);
        if (part.source === 'nodes') {
            const node = isNodeKind(part.fileType)
                ? nodes.getNode(part.fileType, value)
                : undefined;
            return !!node && partHoldsNode(part, node, nodes);
        }
        if (part.source === 'enum') {
            const other = composed.handler.getEnum(part.enum);
            return other instanceof ComposedScribeEnum
                ? holdsWord(other, value, nodes, asked)
                : !!other?.has(value, true);
        }
        return holdsInAnyCase(valuesOf(part, composed.handler), value);
    });
}

/** Whether the values hold the word, whatever its capital letters. */
function holdsInAnyCase(values: Map<string, EnumDatasetValue>, word: string): boolean {
    const lower = word.toLowerCase();
    return values.has(word) || [...values.keys()].some((value) => value.toLowerCase() === lower);
}
