import * as assert from 'assert';

import * as vscode from 'vscode';

import { MobMythicNode } from '../../../src/common/mythicnodes/MythicNode';
import { NodeStore } from '../../../src/common/mythicnodes/nodeStore';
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
});
