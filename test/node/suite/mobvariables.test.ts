import * as assert from 'assert';

import * as vscode from 'vscode';

import { MobMythicNode } from '../../../src/common/mythicnodes/MythicNode';
import { NodeStore } from '../../../src/common/mythicnodes/nodeStore';
import { getMobVariables } from '../../../src/common/schemas/actions/getMobVariables';
import { mobType } from '../nodeFileType';

suite('Variables of a mob', () => {
    /** The mob of the store after reading the text. */
    function read(text: string, name: string): [MobMythicNode, NodeStore] {
        const store = new NodeStore();
        store.replaceDocument(vscode.Uri.parse('untitled:mobs.yml'), mobType, text);
        const mob = store.getNode('mob', name);
        assert.ok(mob instanceof MobMythicNode);
        return [mob, store];
    }

    test('come from the templates too', () => {
        const [mob, store] = read(
            'base:\n  Variables:\n    x: 1\nmob:\n  Template: base\n  Variables:\n    y: 2\n',
            'mob'
        );
        assert.deepStrictEqual([...mob.variables(store)].sort(), ['x', 'y']);
        assert.deepStrictEqual([...mob.missingVariables(store)], ['x']);
    });

    test('are found when two mobs are templates of each other', () => {
        const [a, store] = read(
            'a:\n  Template: b\n  Variables:\n    x: 1\nb:\n  Template: a\n  Variables:\n    y: 2\n',
            'a'
        );
        assert.deepStrictEqual([...a.variables(store)].sort(), ['x', 'y']);
    });

    test('are found when a mob is its own template', () => {
        const [mob, store] = read('self:\n  Template: self\n  Variables:\n    x: 1\n', 'self');
        assert.deepStrictEqual([...mob.variables(store)], ['x']);
    });

    suite('as options', () => {
        const base = vscode.Uri.parse('untitled:base.yml');
        const first = vscode.Uri.parse('untitled:first.yml');
        const second = vscode.Uri.parse('untitled:second.yml');
        const firstText = 'Zed:\n  Template: base\n  Variables:\n    x: 1\n';
        const secondText = 'Zed:\n  Template: base\n  Variables:\n    y: 2\n';
        const store = new NodeStore();
        store.replaceDocument(base, mobType, 'base:\n  Variables:\n    x: 1\n    y: 2\n');
        store.replaceDocument(first, mobType, firstText);
        store.replaceDocument(second, mobType, secondText);

        /** The variables offered under `Variables` of Zed, asked in the document. */
        function offered(document?: { uri: vscode.Uri; text: string }): string[] {
            const options = getMobVariables({ node: 'Zed', document }, store, () => mobType);
            return Object.keys(options).sort();
        }

        test('come from the Node of the document asked about, when two files define it', () => {
            assert.deepStrictEqual(offered({ uri: first, text: firstText }), ['y']);
            assert.deepStrictEqual(offered({ uri: second, text: secondText }), ['x']);
        });

        test('come from the text of the document, saved or not', () => {
            assert.deepStrictEqual(offered({ uri: second, text: 'Zed:\n  Template: base\n' }), [
                'x',
                'y',
            ]);
        });

        test('come from the store when the document does not define the mob', () => {
            assert.deepStrictEqual(offered({ uri: second, text: 'Other:\n  Health: 1\n' }), ['y']);
            assert.deepStrictEqual(offered(), ['y']);
        });
    });
});
