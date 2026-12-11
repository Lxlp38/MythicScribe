import {
    type CompletionItem,
    CompletionItemKind,
    InsertTextFormat,
    MarkupKind,
} from 'vscode-languageserver-types';

import { retriggerCompletionsCommand } from '../completionCommands';
import { getSettings } from '../settings';
import { generateNumbersInRange } from '../utils/schemautils';
import { MythicAttribute } from './ScribeMechanic';
import { getScribeEnumHandler } from './ScribeEnum';
import {
    type BuiltInDatasets,
    META_DATASETS,
    META_KEYWORDS_DATASET,
    PLACEHOLDERS_FOLDER,
    placeholdersPlugin,
} from './publishedDatasets';
import { MetaKeyword, PlaceholderDataset } from './types/Placeholder';

/** The folder of the Placeholder Datasets and of the Meta keyword Dataset. */

/**
 * `text` without its attributes: each `{...}` group, from a `{` to the next `}`, so the text
 * between two groups stays, as in `indexof{value=a}.formatted.remove{value=b}`. A `{` with no
 * `}` after it stays.
 */
function withoutAttributes(text: string): string {
    let result = '';
    let start = 0;
    let open = text.indexOf('{');
    while (open !== -1) {
        const close = text.indexOf('}', open + 1);
        if (close === -1) {
            break;
        }
        result += text.slice(start, open);
        start = close + 1;
        open = text.indexOf('{', start);
    }
    return result + text.slice(start);
}

class PlaceholderSegment {
    public identifier: string;
    public attributes: { name: string; value: string }[] = [];
    constructor(identifier: string) {
        if (identifier.indexOf('{') !== -1 || identifier.indexOf('}') !== -1) {
            const attributeSubstring = identifier.substring(
                identifier.indexOf('{') + 1,
                identifier.lastIndexOf('}')
            );
            const attributePairs = attributeSubstring.split(';');
            attributePairs.forEach((pair) => {
                const [key, value] = pair.split('=');
                if (key && value) {
                    this.attributes.push({ name: key.trim(), value: value.trim() });
                }
            });
            identifier = withoutAttributes(identifier);
        }
        this.identifier = identifier.toLowerCase();
    }
    get(): string[] {
        if (this.attributes.length === 0) {
            return [this.identifier];
        }
        return [this.identifier, this.identifier + this.getAttributesString()];
    }
    getAttributesString(): string {
        return this.attributes.length > 0
            ? `{${this.attributes.map((attr) => `${attr.name}=${attr.value}`).join(';')}}`
            : '';
    }
    toString(): string {
        return this.identifier;
    }
}

class ScriptedPlaceholderSegment extends PlaceholderSegment {
    constructor(identifier: string, get: () => string[], isOwnValue?: (value: string) => boolean) {
        super('[' + identifier.toLowerCase() + ']');
        this.get = get;
        if (isOwnValue) {
            this.isOwnValue = isOwnValue;
        }
    }

    isOwnValue(value: string): boolean {
        return this.get().includes(value);
    }
}

const ScriptedPlaceholderSegmentHandler = {
    segments: new Map<string, ScriptedPlaceholderSegment>(),
    addSegment(segment: ScriptedPlaceholderSegment) {
        this.segments.set(segment.identifier.toLowerCase(), segment);
    },
    getSegment(identifier: string): ScriptedPlaceholderSegment | undefined {
        return this.segments.get(identifier.toLowerCase());
    },
    clearSegments() {
        this.segments.clear();
    },
};

/** Builds a scripted segment, such as `[Integer]`, and registers it so placeholders can use it. */
function addScriptedSegment(
    identifier: string,
    get: () => string[],
    isOwnValue?: (value: string) => boolean
): void {
    ScriptedPlaceholderSegmentHandler.addSegment(
        new ScriptedPlaceholderSegment(identifier, get, isOwnValue)
    );
}

class Placeholder {
    public args: PlaceholderSegment[] = [];
    public attributes: MythicAttribute[] = [];

    constructor(...args: string[]) {
        args.forEach((arg) => {
            const segment = ScriptedPlaceholderSegmentHandler.getSegment(arg);
            if (segment) {
                this.args.push(segment);
            } else {
                this.args.push(new PlaceholderSegment(arg));
            }
        });
    }

    getPlaceholderNodes(): PlaceholderNode[] {
        return this.args.map((arg, index) => {
            const node = new PlaceholderNode(arg);
            if (index === this.args.length - 1) {
                node.isEnd = true;
            }
            return node;
        });
    }
}

export class PlaceholderNode {
    public value: PlaceholderSegment;
    public returnType?: string;
    /** What a whole placeholder or Meta keyword that ends here returns. */
    public description?: string;
    public attributes: MythicAttribute[] = [];
    public children: Record<string, PlaceholderNode> = {};
    constructor(value: PlaceholderSegment, returnType?: string) {
        this.value = value;
        this.returnType = returnType;
    }
    public isEnd: boolean = false;

    toString(): string {
        return this.value.toString();
    }

    addNodes(nodes: PlaceholderNode[]) {
        const headNode = nodes.shift();
        if (headNode) {
            const headNodeHash = headNode.toString();
            const existingNode = this.children[headNodeHash];
            if (existingNode) {
                existingNode.addNodes(nodes);
            } else {
                this.children[headNodeHash] = headNode;
                headNode.addNodes(nodes);
            }
        }
    }

    mergeNode(node: PlaceholderNode) {
        Object.values(node.children).forEach((child) => {
            const existingChild = this.children[child.toString()];
            if (existingChild) {
                existingChild.mergeNode(child);
            } else {
                this.children[child.toString()] = child;
            }
        });
    }

    getChild(key: string): PlaceholderNode | undefined {
        return this.children[key];
    }

    printTree(indent = 0): string {
        let output = ' '.repeat(indent) + this.toString() + ' -> ' + this.value.get() + '\n';
        Object.values(this.children).forEach((child) => {
            output += child.printTree(indent + 2);
        });
        return output;
    }

    generateCompletions(): CompletionItem[] {
        const completions: CompletionItem[] = [];

        Object.values(this.children).forEach((child) => {
            child.value.get().forEach((value) => {
                if (Object.keys(child.children).length > 0) {
                    if (child.isEnd) {
                        completions.push(child.newCompletion(value + '>'));
                    }
                    completions.push({
                        ...child.newCompletion(value),
                        insertText: value + '.',
                        insertTextFormat: InsertTextFormat.Snippet,
                        command: retriggerCompletionsCommand,
                    });
                } else {
                    completions.push({
                        ...child.newCompletion(value),
                        insertText: value + '>',
                        insertTextFormat: InsertTextFormat.Snippet,
                    });
                }
            });
        });

        return completions;
    }

    private newCompletion(label: string): CompletionItem {
        const completion: CompletionItem = {
            label,
            kind: CompletionItemKind.Field,
            detail: this.returnType,
        };
        if (this.description) {
            completion.documentation = { kind: MarkupKind.Markdown, value: this.description };
        }
        return completion;
    }
}

const ScribePlaceholderRoot = new PlaceholderNode(new PlaceholderSegment('root'));

function parsePlaceholder(placeholder: string): Placeholder {
    const args = placeholder.split('.');
    return new Placeholder(...args);
}

function findMatchingChildNodeByValue(
    node: PlaceholderNode,
    value: string
): PlaceholderNode | undefined {
    const foundNode = node.children[value];
    if (foundNode) {
        return foundNode;
    }
    return Object.values(node.children).find((child) => {
        if (child.value instanceof ScriptedPlaceholderSegment) {
            return child.value.isOwnValue(value);
        }
        return false;
    });
}

/** The place of a segment of a written placeholder: from its first character to its `.` or end. */
interface WrittenSegment {
    start: number;
    end: number;
}

/**
 * The segments of a written placeholder: the text between its `.`s outside argument groups. A
 * group runs from a `{` to the next `}`, or to the end of the text while it is being written.
 */
function writtenSegments(text: string): WrittenSegment[] {
    const segments: WrittenSegment[] = [];
    let start = 0;
    let inGroup = false;
    for (let at = 0; at < text.length; at++) {
        const char = text[at];
        if (char === '{') {
            inGroup = true;
        } else if (char === '}') {
            inGroup = false;
        } else if (char === '.' && !inGroup) {
            segments.push({ start, end: at });
            start = at + 1;
        }
    }
    segments.push({ start, end: text.length });
    return segments;
}

/** A known segment of a written placeholder, with its place in the text. */
export interface PlaceholderSegmentAt {
    node: PlaceholderNode;
    /** The segment as written, without its argument groups. */
    name: string;
    /** The place of the segment as written, its argument groups included. */
    start: number;
    end: number;
}

/**
 * Each segment of a written placeholder, the text between `<` and `>` such as `caster.stat.Name`,
 * with its node and place, up to the first that is not known; `parsed` says whether every segment
 * is known. The one parser of placeholders.
 */
export function parseWrittenPlaceholder(text: string): {
    segments: PlaceholderSegmentAt[];
    parsed: boolean;
} {
    const segments: PlaceholderSegmentAt[] = [];
    let currentNode = ScribePlaceholderRoot;
    for (const { start, end } of writtenSegments(text)) {
        const name = withoutAttributes(text.slice(start, end));
        const node = findMatchingChildNodeByValue(currentNode, name);
        if (!node) {
            return { segments, parsed: false };
        }
        segments.push({ node, name, start, end });
        currentNode = node;
    }
    return { segments, parsed: true };
}

/**
 * What completes at a column of a row inside a placeholder being written: after its `<`, the
 * first segments; after a `.`, the segments that follow the one before it, when every segment
 * before it is known. None outside a placeholder or in an argument group.
 */
export function placeholderCompletionsAt(
    row: string,
    column: number
): CompletionItem[] | undefined {
    const before = row.slice(0, column);
    const open = before.lastIndexOf('<');
    if (open === -1) {
        return undefined;
    }
    const written = before.slice(open + 1);
    if (written.includes('>')) {
        return undefined;
    }
    const segments = writtenSegments(written);
    const typed = segments.pop()!;
    const typedText = written.slice(typed.start);
    if (typedText.lastIndexOf('{') > typedText.lastIndexOf('}')) {
        return undefined;
    }
    if (segments.length === 0) {
        return ScribePlaceholderRoot.generateCompletions();
    }
    const read = parseWrittenPlaceholder(written.slice(0, typed.start - 1));
    return read.parsed
        ? read.segments[read.segments.length - 1].node.generateCompletions()
        : undefined;
}

/** Replaces the placeholders with those of the Placeholder Datasets, merged into one. */
export function initializePlaceholders(placeholderDataset: PlaceholderDataset) {
    ScriptedPlaceholderSegmentHandler.clearSegments();
    ScribePlaceholderRoot.children = {};

    // Generate scripted placeholder segments from enums
    getScribeEnumHandler().enums.forEach((enumNode) => {
        addScriptedSegment(enumNode.identifier, () => Array.from(enumNode.getDataset().keys()));
    });
    // Generate scripted placeholder segments for common types
    addScriptedSegment(
        'Integer',
        () => generateNumbersInRange(0, 10, 1).map((num) => num.toString()),
        (value) => !Number.isNaN(Number.parseInt(value))
    );
    addScriptedSegment(
        'Float',
        () => generateNumbersInRange(0, 10, 0.5, true).map((num) => num.toString()),
        (value) => !Number.isNaN(Number.parseFloat(value))
    );
    addScriptedSegment(
        'Double',
        () => generateNumbersInRange(0, 10, 0.5, true).map((num) => num.toString()),
        (value) => !Number.isNaN(Number.parseFloat(value))
    );
    addScriptedSegment(
        'IntegerRange',
        () => ['1to2', '-1to2', '-2to-1'],
        (value) => /^-?\d+to-?\d+$/.test(value)
    );
    addScriptedSegment(
        'FloatRange',
        () => ['1.0to2.0', '-1.0to2.0', '-2.0to-1.0'],
        (value) => /^-?\d+(\.\d+)?to-?\d+(\.\d+)?$/.test(value)
    );
    addScriptedSegment(
        'Map',
        () => ['key1=value1', 'key2=value2', 'key1=value1;key2=value2'],
        (value) => /^[^;=]+=/.test(value)
    );
    addScriptedSegment(
        'List',
        () => ['value1', 'value1,value2', 'value1,value2,value3'],
        (value) => /^[^,]+(,[^,]+)*$/.test(value)
    );
    addScriptedSegment(
        'Set',
        () => ['value1', 'value1,value2', 'value1,value2,value3'],
        (value) => /^[^,]+(,[^,]+)*$/.test(value)
    );
    addScriptedSegment(
        'Vector',
        () => ['1,2,3', '1.0,2.0,3.0'],
        (value) => /^-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(value)
    );

    ['VariableName', 'Text', 'Value', 'Key', 'Namespace'].forEach((name) => {
        addScriptedSegment(
            name,
            () => [],
            () => true
        );
    });

    // Generate placeholder nodes for all placeholder enums
    for (const [name, value] of Object.entries(placeholderDataset)) {
        for (const written of [name, ...value.aliases]) {
            const placeholderNodes = parsePlaceholder(written).getPlaceholderNodes();
            const lastNode = placeholderNodes[placeholderNodes.length - 1];
            lastNode.returnType = value.returnType;
            lastNode.description = value.description;

            ScribePlaceholderRoot.addNodes(placeholderNodes);
        }
    }

    // Add the Custom Placeholder placeholder. I wrote that right.
    ScribePlaceholderRoot.addNodes(
        parsePlaceholder('placeholder.[CustomPlaceholder]').getPlaceholderNodes()
    );
}

interface MetaKeywordData {
    input: string;
    nodes: PlaceholderNode[];
    output: string;
}

const ScribePlaceholderMetaKeywordsRoot: MetaKeywordData[] = [];

/**
 * Replaces the Meta keywords with those of the Meta keyword Dataset, and puts each after the
 * placeholders and keywords of its type. The placeholders are initialized first.
 */
export function initializeMetaKeywords(mkDataset: MetaKeyword[]) {
    ScribePlaceholderMetaKeywordsRoot.length = 0;
    for (const value of mkDataset) {
        const nodes = parsePlaceholder(value.keyword).getPlaceholderNodes();
        const lastNode = nodes[nodes.length - 1];
        lastNode.returnType = value.returnType;
        lastNode.description = value.returnValue;
        ScribePlaceholderMetaKeywordsRoot.push({
            input: value.originType,
            nodes,
            output: value.returnType,
        });
    }

    const universalNodes = ScribePlaceholderMetaKeywordsRoot.filter((mk) => mk.input === 'ALL');
    universalNodes.forEach((mk) => {
        ScribePlaceholderMetaKeywordsRoot.forEach((otherMk) => {
            otherMk.nodes[otherMk.nodes.length - 1].addNodes(Array.from(mk.nodes));
        });
    });

    const polymorphicNodes = ScribePlaceholderMetaKeywordsRoot.filter((mk) => mk.output === 'ALL');
    polymorphicNodes.forEach((mk) => {
        ScribePlaceholderMetaKeywordsRoot.forEach((otherMk) => {
            mk.nodes[mk.nodes.length - 1].addNodes(Array.from(otherMk.nodes));
        });
    });

    ScribePlaceholderMetaKeywordsRoot.forEach((mk) => {
        ScribePlaceholderMetaKeywordsRoot.forEach((otherMk) => {
            if (mk.input === otherMk.output) {
                otherMk.nodes[otherMk.nodes.length - 1].addNodes(Array.from(mk.nodes));
            }
        });
    });

    // A variable can hold any type, so every Meta keyword can follow its name.
    variableNameNodes().forEach((variableName) => {
        ScribePlaceholderMetaKeywordsRoot.forEach((mk) => {
            variableName.addNodes(Array.from(mk.nodes));
        });
    });

    linkReturnTypesToMetaKeywords();
}

/**
 * The `[VariableName]` node of each placeholder `<scope>.var.[VariableName]`, whatever the scope
 * and at any depth, as `caster.furniture.var.[VariableName]`.
 */
function variableNameNodes(): PlaceholderNode[] {
    const found: PlaceholderNode[] = [];
    const visited = new WeakSet<PlaceholderNode>();

    function visitScopes(node: PlaceholderNode) {
        for (const scope of Object.values(node.children)) {
            if (visited.has(scope)) {
                continue;
            }
            visited.add(scope);
            const variableName = scope.getChild('var')?.getChild('[variablename]');
            if (variableName) {
                found.push(variableName);
            }
            visitScopes(scope);
        }
    }

    visitScopes(ScribePlaceholderRoot);
    return found;
}

function linkReturnTypesToMetaKeywords() {
    const visited = new WeakSet<PlaceholderNode>();

    function stampNode(node: PlaceholderNode) {
        if (visited.has(node)) {
            return;
        }
        visited.add(node);

        if (node.isEnd && node.returnType) {
            ScribePlaceholderMetaKeywordsRoot.filter(
                (mk) =>
                    mk.input.toLowerCase() === node.returnType?.toLowerCase() || mk.input === 'ALL'
            ).forEach((mk) => {
                node.addNodes(Array.from(mk.nodes));
            });
        }

        Object.values(node.children).forEach(stampNode);
    }

    stampNode(ScribePlaceholderRoot);
}

/**
 * The Placeholder Datasets of the Plugins as one, the Plugins in the order of `meta/plugins.json`
 * and those it lacks last, as the old data merges them: a later Plugin's placeholder of the same
 * name replaces the earlier one's, in its place.
 */
export function mergePlaceholderDatasets(
    datasets: { plugin: string; dataset: PlaceholderDataset }[],
    plugins: string[]
): PlaceholderDataset {
    const order = plugins.map((plugin) => plugin.toLowerCase());
    const rank = (plugin: string) => {
        const index = order.indexOf(plugin.toLowerCase());
        return index === -1 ? order.length : index;
    };
    const sorted = [...datasets].sort((a, b) => rank(a.plugin) - rank(b.plugin));
    return Object.assign({}, ...sorted.map(({ dataset }) => dataset));
}

/** The Placeholder Datasets of Custom datasets and their Meta keywords, read. */
export interface CustomPlaceholderFiles {
    metaKeywords: MetaKeyword[];
    /** Each under its Plugin, the name of its file as written. */
    datasets: { plugin: string; dataset: PlaceholderDataset }[];
}

/** The Placeholder Datasets and the Meta keyword Dataset, read. */
export interface PlaceholderFiles extends CustomPlaceholderFiles {
    plugins: string[];
}

export function readPlaceholders(datasets: BuiltInDatasets): PlaceholderFiles {
    return {
        metaKeywords: datasets.list<MetaKeyword>(META_KEYWORDS_DATASET),
        plugins: datasets.list<string>(META_DATASETS.plugins),
        datasets: datasets
            .pathsIn(PLACEHOLDERS_FOLDER)
            .filter((path) => path !== META_KEYWORDS_DATASET)
            .map((path) => ({
                plugin: placeholdersPlugin(path),
                dataset: datasets.object<PlaceholderDataset>(path),
            })),
    };
}

/**
 * Puts the placeholders of a new set of Datasets in use, once its Enums are: their names are
 * segments of placeholders. Those of the Plugins that `MythicScribe.enabledPlugins` turns off are
 * left out. The built-in Placeholder Datasets, one per Plugin, are merged by
 * {@link mergePlaceholderDatasets}; then those of the Custom datasets, in the order they come, a
 * later one's Placeholder winning whatever their Plugin. The Custom Placeholders win over the
 * built-in ones, and the Custom Meta keywords over the built-in ones of their keyword, a later one
 * winning.
 */
export function setPlaceholders(builtIn: PlaceholderFiles, custom: CustomPlaceholderFiles): void {
    const enabled = ({ plugin }: { plugin: string }) => getSettings().isPluginEnabled(plugin);
    const merged = mergePlaceholderDatasets(builtIn.datasets.filter(enabled), builtIn.plugins);
    const customMerged: PlaceholderDataset = Object.assign(
        {},
        ...custom.datasets.filter(enabled).map(({ dataset }) => dataset)
    );
    initializePlaceholders(withCustomPlaceholders(merged, customMerged));
    initializeMetaKeywords(withCustomMetaKeywords(builtIn.metaKeywords, custom.metaKeywords));
}

/**
 * The built-in Placeholders with the Custom ones: a Custom Placeholder replaces the built-in one
 * of its name, in its place, and its name is no longer an alias of a built-in one; the others
 * follow. Placeholders are read without case, so names are compared without it.
 */
function withCustomPlaceholders(
    builtIn: PlaceholderDataset,
    custom: PlaceholderDataset
): PlaceholderDataset {
    const customNames = new Set(Object.keys(custom).map((name) => name.toLowerCase()));
    const isCustom = (name: string) => customNames.has(name.toLowerCase());
    const notPlaced = new Map(
        Object.entries(custom).map((entry) => [entry[0].toLowerCase(), entry])
    );
    const merged: PlaceholderDataset = {};
    for (const [name, placeholder] of Object.entries(builtIn)) {
        if (!isCustom(name)) {
            merged[name] = {
                ...placeholder,
                aliases: placeholder.aliases.filter((alias) => !isCustom(alias)),
            };
            continue;
        }
        const replacing = notPlaced.get(name.toLowerCase());
        if (replacing) {
            notPlaced.delete(name.toLowerCase());
            merged[replacing[0]] = replacing[1];
        }
    }
    for (const [name, placeholder] of notPlaced.values()) {
        merged[name] = placeholder;
    }
    return merged;
}

/** The built-in Meta keywords with the Custom ones: one of a built-in keyword replaces it. */
function withCustomMetaKeywords(builtIn: MetaKeyword[], custom: MetaKeyword[]): MetaKeyword[] {
    const byKeyword = new Map<string, MetaKeyword>();
    for (const metaKeyword of [...builtIn, ...custom]) {
        byKeyword.set(metaKeyword.keyword.toLowerCase(), metaKeyword);
    }
    return [...byKeyword.values()];
}
