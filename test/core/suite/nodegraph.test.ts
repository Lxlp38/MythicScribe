import * as assert from 'assert';

import { nodeGraph } from '../../../src/core/mythicnodes/nodeGraph';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import { nodeFileType } from '../nodeFileType';
import { useShippedComposedEnums, useShippedFileTypes } from '../shippedDatasets';

const description = '';
/** Mobs that name mobs in `Template`, `Mount` and `Escort`, and an item in `Weapon`. */
const mobs = nodeFileType('mob', {
    Template: { type: 'csv', of: 'mob', template: true, description },
    Mount: { type: 'enum', enum: 'mob', description },
    Escort: { type: 'enum', enum: 'mob', description },
    Weapon: { type: 'enum', enum: 'item', description },
});
const items = nodeFileType('item', {});
const a = 'untitled:a.yml';
const b = 'untitled:b.yml';

// The graph reads a store filled from plain text: no webview, no editor.
suite('The graph of Nodes', () => {
    // A name is a kind of Node while the Datasets in use say so.
    suiteSetup(() => useShippedFileTypes());
    // An Enum draws from Nodes while the Datasets in use say so.
    useShippedComposedEnums();

    let store: NodeStore;

    setup(() => {
        store = new NodeStore();
    });

    /** The Nodes of a document, of one kind. */
    function nodesIn(uri: string) {
        return store.nodesOf('mob').filter((node) => node.uri === uri);
    }

    /** Each Node of the graph as `bucket type name`, in its order. */
    function shown(graph: ReturnType<typeof nodeGraph>): string[] {
        return graph.nodes.map(({ node, bucket }) => `${bucket} ${node.type} ${node.name.text}`);
    }

    /** Each connection of the graph as `from -via-> to`. */
    function connections(graph: ReturnType<typeof nodeGraph>): string[] {
        return graph.connections.map(
            ({ from, to, via }) => `${from.name.text} -${via}-> ${to.name.text}`
        );
    }

    test('a start Node is in scope, and its template and the Node it links are linked', () => {
        store.replaceDocument(a, mobs, 'Rider:\n  Template: Base\n  Mount: Horse\n');
        store.replaceDocument(b, mobs, 'Base:\n  Health: 1\nHorse:\n  Health: 1\n');

        const graph = nodeGraph(store, nodesIn(a), []);

        assert.deepStrictEqual(shown(graph), [
            'inScope mob Rider',
            'linked mob Base',
            'linked mob Horse',
        ]);
    });

    test('a template that no file defines is undefined, and shown once', () => {
        store.replaceDocument(a, mobs, 'A:\n  Template: Ghost\nB:\n  Template: Ghost\n');

        const graph = nodeGraph(store, nodesIn(a), []);

        assert.deepStrictEqual(shown(graph), [
            'inScope mob A',
            'inScope mob B',
            'undefined mob Ghost',
        ]);
    });

    test('a Node in two buckets is shown once, in the first', () => {
        store.replaceDocument(a, mobs, 'Base:\n  Health: 1\nRider:\n  Template: Base\n');

        const graph = nodeGraph(store, nodesIn(a), []);

        assert.deepStrictEqual(shown(graph), ['inScope mob Base', 'inScope mob Rider']);
    });

    test('a hidden type is left out, as a start Node and as a Link', () => {
        store.replaceDocument(a, mobs, 'Knight:\n  Weapon: Sword\n');
        store.replaceDocument(b, items, 'Sword:\n  Id: x\n');
        const starts = [...nodesIn(a), ...store.nodesOf('item')];

        assert.deepStrictEqual(shown(nodeGraph(store, starts, [])), [
            'inScope mob Knight',
            'inScope item Sword',
        ]);
        const hidden = nodeGraph(store, starts, ['item']);
        assert.deepStrictEqual(shown(hidden), ['inScope mob Knight']);
        assert.deepStrictEqual(connections(hidden), []);
    });

    test('one connection per linked pair, and one per template', () => {
        store.replaceDocument(
            a,
            mobs,
            'Rider:\n  Template: Base, Ghost\n  Mount: Horse\n  Escort: Horse\n  Weapon: Horse\n' +
                'Other:\n  Mount: Horse\n'
        );
        store.replaceDocument(b, mobs, 'Base:\n  Health: 1\nHorse:\n  Health: 1\n');
        store.replaceDocument('untitled:c.yml', items, 'Horse:\n  Id: x\n');

        const graph = nodeGraph(store, nodesIn(a), []);

        assert.deepStrictEqual(connections(graph), [
            'Rider -template-> Base',
            'Rider -template-> Ghost',
            'Rider -link-> Horse',
            'Rider -link-> Horse',
            'Other -link-> Horse',
        ]);
        assert.deepStrictEqual(
            graph.connections.filter(({ via }) => via === 'link').map(({ to }) => to.type),
            ['mob', 'item', 'mob']
        );
    });
});
