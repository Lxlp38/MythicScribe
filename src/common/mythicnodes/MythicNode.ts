import * as vscode from 'vscode';
import type { Link } from '@common/links';
import type { registryKey } from '@common/objectInfos';

/** The places of the Links to each Node of a kind, by name. */
type NodeLinks = Map<string, vscode.Range[]>;

/** Finds a Node by its kind and name, such as the document store. */
export interface NodeLookup {
    getNode(type: registryKey, name: string): MythicNode | undefined;
}

/** A part of a Node: its text and its place in the file. */
interface NodePart {
    text: string;
    range: vscode.Range;
}

/** A Node as `readNodes` reads it from the text of its file. */
export class MythicNode {
    /** The templates it names, with their places. */
    templates: NodeLinks = new Map();
    /** Its Links to other Nodes, by kind of Node. Templates are in `templates` instead. */
    links: Partial<Record<registryKey, NodeLinks>> = {};
    /** Each of its Links but templates, with its place, for the warnings. */
    linkPlaces: { link: Link; range: vscode.Range }[] = [];
    metadata = new Map<string, unknown>();

    constructor(
        public type: registryKey,
        public uri: vscode.Uri,
        public range: vscode.Range,
        /** The comment lines above it, without their `#`. */
        public description: NodePart,
        public name: NodePart
    ) {}

    get hash(): string {
        return `${this.uri.toString()}#${this.range.start.line}`;
    }

    /** Its own metadata, or else that of its nearest template that has it. */
    public getTemplatedMetadata<T>(
        target: string,
        nodes: NodeLookup,
        seen = new Set<MythicNode>()
    ): T | undefined {
        if (this.metadata.has(target)) {
            return this.metadata.get(target) as T;
        }
        // Two Nodes can be templates of each other.
        seen.add(this);
        for (const [name] of Array.from(this.templates).reverse()) {
            const template = nodes.getNode(this.type, name);
            if (template && !seen.has(template)) {
                const metadata = template.getTemplatedMetadata<T>(target, nodes, seen);
                if (metadata) {
                    return metadata;
                }
            }
        }
        return undefined;
    }
}

export class MobMythicNode extends MythicNode {
    /** Its variables and those of its templates. */
    variables(nodes: NodeLookup): Set<string> {
        return this.fetchVariables(nodes, new Set());
    }

    /** `seen` has the mobs on the way here: two can be templates of each other. */
    private fetchVariables(nodes: NodeLookup, seen: Set<MobMythicNode>): Set<string> {
        const fetchedVariables = new Set<string>();
        if (seen.has(this)) {
            return fetchedVariables;
        }
        seen.add(this);
        (this.metadata.get('variables') as Set<string> | undefined)?.forEach((variable) =>
            fetchedVariables.add(variable)
        );
        for (const [name] of this.templates) {
            const template = nodes.getNode('mob', name);
            if (template instanceof MobMythicNode) {
                template
                    .fetchVariables(nodes, seen)
                    .forEach((variable) => fetchedVariables.add(variable));
            }
        }
        return fetchedVariables;
    }

    /** The variables of its templates that it does not set itself. */
    missingVariables(nodes: NodeLookup): Set<string> {
        const variables = this.variables(nodes);
        (this.metadata.get('variables') as Set<string> | undefined)?.forEach((variable) =>
            variables.delete(variable)
        );
        return variables;
    }
}

/** A template that no file defines, for the graph. */
export class MockMythicNode extends MythicNode {
    constructor(type: registryKey, name: string, creator: MythicNode) {
        const nowhere = new vscode.Range(0, 0, 0, 0);
        super(
            type,
            creator.uri,
            creator.range,
            { text: '', range: nowhere },
            { text: name, range: creator.name.range }
        );
    }
    override get hash(): string {
        return `Mock:${this.name.text}@${this.type}`;
    }
}
