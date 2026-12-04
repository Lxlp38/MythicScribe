import * as assert from 'assert';

import * as sinon from 'sinon';

import { MobMythicNode, MythicNodeHandler } from '../../../src/common/mythicnodes/MythicNode';

suite('Variables of a mob', () => {
    const mobs = new Map<string, MobMythicNode>();

    /** A mob with these templates and variables, and nothing else. */
    function addMob(name: string, templates: string[], variables: string[]): MobMythicNode {
        const mob = Object.create(MobMythicNode.prototype) as MobMythicNode;
        mob.templates = new Map(templates.map((template) => [template, []]));
        mob.metadata = new Map([['variables', new Set(variables)]]);
        mobs.set(name, mob);
        return mob;
    }

    setup(() => {
        mobs.clear();
        sinon
            .stub(MythicNodeHandler.registry.mob, 'getNode')
            .callsFake((name: string) => mobs.get(name));
    });

    teardown(() => sinon.restore());

    test('come from the templates too', () => {
        addMob('base', [], ['x']);
        const mob = addMob('mob', ['base'], ['y']);
        assert.deepStrictEqual([...mob.variables].sort(), ['x', 'y']);
        assert.deepStrictEqual([...mob.missingVariables], ['x']);
    });

    test('are found when two mobs are templates of each other', () => {
        const a = addMob('a', ['b'], ['x']);
        addMob('b', ['a'], ['y']);
        assert.deepStrictEqual([...a.variables].sort(), ['x', 'y']);
    });

    test('are found when a mob is its own template', () => {
        const mob = addMob('self', ['self'], ['x']);
        assert.deepStrictEqual([...mob.variables], ['x']);
    });
});
