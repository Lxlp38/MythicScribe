import * as vscode from 'vscode';
import { retriggerCompletionsCommand } from '@common/constants';

import { generateNumbersInRange } from '../utils/schemautils';
import { MythicAttribute } from './ScribeMechanic';
import { getScribeEnumHandler } from './ScribeEnum';
import { atlasDataNode } from './AtlasNode';
import { ScribeCloneableFile } from './ScribeCloneableFile';
import { AtlasFileNodeImpl } from './types/AtlasNode';
import { MetaKeyword, PlaceholderDataset } from './types/Placeholder';

/** The folder of the Placeholder Datasets and of the Meta keyword Dataset. */
const PLACEHOLDER_FOLDER = 'placeholders';
const META_KEYWORD_FILE = `${PLACEHOLDER_FOLDER}/metakeywords.json`;
/** The Plugins, in the order the old data merges their placeholders in. */
const PLUGIN_LIST_FILE = 'meta/plugins.json';

/**
 * `text` without its attributes: each `{...}` group, from a `{` to the next `}`, so the text
 * between two groups stays, as in `indexof{value=a}.formatted.remove{value=b}`. A `{` with no
 * `}` after it stays.
 */
export function withoutAttributes(text: string): string {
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

    generateCompletions(): vscode.CompletionItem[] {
        const completions: vscode.CompletionItem[] = [];

        Object.values(this.children).forEach((child) => {
            child.value.get().forEach((value) => {
                const completion = child.newCompletion(value);
                if (Object.keys(child.children).length > 0) {
                    if (child.isEnd) {
                        completions.push(child.newCompletion(value + '>'));
                    }
                    completion.insertText = new vscode.SnippetString(value + '.');
                    completion.command = retriggerCompletionsCommand;
                } else {
                    completion.insertText = new vscode.SnippetString(value + '>');
                }
                completions.push(completion);
            });
        });

        return completions;
    }

    private newCompletion(label: string): vscode.CompletionItem {
        const completion = new vscode.CompletionItem(label, vscode.CompletionItemKind.Field);
        completion.detail = this.returnType;
        if (this.description) {
            completion.documentation = new vscode.MarkdownString(this.description);
        }
        return completion;
    }
}

export const ScribePlaceholderRoot = new PlaceholderNode(new PlaceholderSegment('root'));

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

/**
 * The node of each segment of a written placeholder, such as `caster.stat.Name`, up to the
 * first that is not known. The one parser of placeholders.
 */
export function parseWrittenPlaceholder(placeholder: string): PlaceholderNode[] {
    placeholder = placeholder.replace(/>\s*$/, '').replace(/^\s*</g, '');
    placeholder = withoutAttributes(placeholder);
    const nodes: PlaceholderNode[] = [];
    const segments = placeholder.split('.');
    let currentNode = ScribePlaceholderRoot;

    for (const seg of segments) {
        const nextNode = findMatchingChildNodeByValue(currentNode, seg);

        if (!nextNode) {
            return nodes;
        }

        nodes.push(nextNode);
        currentNode = nextNode;
    }

    return nodes;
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

    ['caster', 'target', 'skill', 'world', 'global', 'furniture'].forEach((name) => {
        const variablePlaceholderLastNode = ScribePlaceholderRoot.getChild(name)
            ?.getChild('var')
            ?.getChild('[variablename]');

        if (variablePlaceholderLastNode) {
            ScribePlaceholderMetaKeywordsRoot.forEach((mk) => {
                variablePlaceholderLastNode.addNodes(Array.from(mk.nodes));
            });
        }
    });

    linkReturnTypesToMetaKeywords();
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

/** The Placeholder Datasets and the Meta keyword Dataset, read. */
export interface PlaceholderFiles {
    metaKeywords: MetaKeyword[];
    plugins: string[];
    datasets: { plugin: string; dataset: PlaceholderDataset }[];
}

export async function readPlaceholders(
    context: vscode.ExtensionContext
): Promise<PlaceholderFiles> {
    const metaKeywordFile = atlasDataNode.getNode(META_KEYWORD_FILE);
    const pluginList = atlasDataNode.getNode(PLUGIN_LIST_FILE);
    const placeholderFiles = (atlasDataNode.getNode(PLACEHOLDER_FOLDER)?.getFiles() ?? []).filter(
        (file) => file !== metaKeywordFile
    );
    const [metaKeywords, plugins, datasets] = await Promise.all([
        metaKeywordFile instanceof AtlasFileNodeImpl
            ? new ScribeCloneableFile<MetaKeyword>(context, metaKeywordFile).get()
            : [],
        pluginList instanceof AtlasFileNodeImpl
            ? new ScribeCloneableFile<string>(context, pluginList).get()
            : [],
        Promise.all(
            placeholderFiles.map(async (file) => ({
                plugin: file.identifier,
                dataset: await new ScribeCloneableFile<PlaceholderDataset>(
                    context,
                    file
                ).getObject(),
            }))
        ),
    ]);
    return { metaKeywords, plugins, datasets };
}

/**
 * Puts the placeholders of a new set of Datasets in use, once its Enums are: their names are
 * segments of placeholders. The Placeholder Datasets, one per Plugin, are merged by
 * {@link mergePlaceholderDatasets}.
 */
export function setPlaceholders({ metaKeywords, plugins, datasets }: PlaceholderFiles): void {
    initializePlaceholders(mergePlaceholderDatasets(datasets, plugins));
    initializeMetaKeywords(metaKeywords);
}
