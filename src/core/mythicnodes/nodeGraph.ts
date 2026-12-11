/**
 * Which Nodes a graph shows, and how each is reached: from the Nodes it starts with, through
 * their templates and their Links. It returns plain data; `src/common/mythicnodes/nodeView.ts`
 * draws it.
 */
import type { NodeKind } from '@core/fileType';

import { MockMythicNode, MythicNode } from './MythicNode';
import type { NodeStore } from './nodeStore';

/**
 * How the graph reaches a Node:
 * - `inScope`: a Node it starts with.
 * - `linked`: a Node that a file defines, reached by a template or a Link: it can be discovered.
 * - `undefined`: a template that no file defines.
 */
export type NodeBucket = 'inScope' | 'linked' | 'undefined';

interface GraphNode {
    node: MythicNode;
    bucket: NodeBucket;
}

/** `from` names `to`, as a template or by a Link. */
interface GraphConnection {
    from: MythicNode;
    to: MythicNode;
    via: 'template' | 'link';
}

export interface NodeGraph {
    /** Each Node once, in scope first, then linked, then undefined. */
    nodes: GraphNode[];
    /** How the Nodes name each other, each once. */
    connections: GraphConnection[];
}

/** Where the graph finds the Nodes that a Node names, such as the document store. */
export type GraphLookup = Pick<NodeStore, 'getNode' | 'linksOf'>;

/** The graph of the start Nodes, their templates and the Nodes they link, without the hidden kinds. */
export function nodeGraph(
    lookup: GraphLookup,
    startNodes: MythicNode[],
    hiddenTypes: NodeKind[]
): NodeGraph {
    const shown = (type: NodeKind) => !hiddenTypes.includes(type);
    const buckets: Record<NodeBucket, Map<string, MythicNode>> = {
        inScope: new Map(),
        linked: new Map(),
        undefined: new Map(),
    };
    const connections = new Map<string, GraphConnection>();
    const connect = (from: MythicNode, to: MythicNode, via: GraphConnection['via']) => {
        const key = `${from.hash}>${to.hash}>${via}`;
        if (!connections.has(key)) {
            connections.set(key, { from, to, via });
        }
    };

    for (const node of startNodes.filter(({ type }) => shown(type))) {
        buckets.inScope.set(node.hash, node);

        for (const [name] of node.templates) {
            const defined = lookup.getNode(node.type, name);
            const template = defined ?? new MockMythicNode(node.type, name, node);
            buckets[defined ? 'linked' : 'undefined'].set(template.hash, template);
            connect(node, template, 'template');
        }

        for (const { link } of lookup.linksOf(node)) {
            // A Link may name several kinds, as a drop an item or a droptable: the graph shows
            // each that a file defines.
            for (const kind of link.nodeKinds.filter(shown)) {
                const linked = lookup.getNode(kind, link.name);
                if (linked) {
                    buckets.linked.set(linked.hash, linked);
                    connect(node, linked, 'link');
                }
            }
        }
    }

    const seen = new Set<string>();
    const nodes: GraphNode[] = [];
    for (const bucket of ['inScope', 'linked', 'undefined'] as const) {
        buckets[bucket].forEach((node, hash) => {
            if (!seen.has(hash)) {
                seen.add(hash);
                nodes.push({ node, bucket });
            }
        });
    }
    return { nodes, connections: [...connections.values()] };
}
