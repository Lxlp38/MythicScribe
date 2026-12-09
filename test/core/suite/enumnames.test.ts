import * as assert from 'assert';

import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { Enum } from '../../../src/core/datasets/types/Enum';
import { Mechanic } from '../../../src/core/datasets/types/Mechanic';

function effect(fields: Partial<Mechanic>): Mechanic {
    return {
        plugin: 'MythicMobs',
        class: 'C',
        name: [],
        description: 'Does it',
        link: '',
        attributes: [],
        ...fields,
    };
}

suite('Mechanics with the names of an Enum', () => {
    // Taken at each test: a suite that loads the Datasets before this one replaces the registries.
    let registry: typeof ScribeMechanicHandler.registry.consumeeffect;

    setup(async () => {
        registry = ScribeMechanicHandler.registry.consumeeffect;
        ScribeMechanicHandler.emptyDatasets();
        const handler = getScribeEnumHandler();
        handler.emptyDatasets();
        handler.initializeScriptedEnums();
        await registry.addMechanic(
            effect({ class: 'SOUND', name: ['sound'], description: 'Plays it' }),
            effect({
                class: 'DEFAULT',
                names: 'effecttype',
                attributes: [{ name: ['duration'], description: '', default_value: '' }],
            })
        );
    });

    teardown(() => ScribeMechanicHandler.emptyDatasets());

    function loadEnum(...values: string[]) {
        setEnum(Object.fromEntries(values.map((value) => [value, {}])));
    }

    function setEnum(values: Enum) {
        const handler = getScribeEnumHandler();
        handler.addLambdaEnum('effecttype', []);
        handler.getEnum('effecttype')!.setDataset(values);
    }

    function labels() {
        return registry.mechanicCompletions.map(({ label }) => label);
    }

    test('each value is a name, in any case', () => {
        loadEnum('SPEED', 'NIGHT_VISION');
        const speed = registry.getMechanicByName('Speed');
        assert.deepStrictEqual(speed?.name, ['speed']);
        assert.ok(speed.getAttributeByName('duration'));
        assert.ok(registry.getMechanicByName('night_vision'));
        assert.strictEqual(registry.getMechanicByName('slowness'), undefined);
    });

    test('the names complete after the others', () => {
        loadEnum('SPEED', 'NIGHT_VISION');
        assert.deepStrictEqual(labels(), ['sound', 'speed', 'night_vision']);
    });

    test('a name that a mechanic has already is not given to another', () => {
        loadEnum('SOUND', 'SPEED');
        assert.strictEqual(registry.getMechanicByName('sound')?.description, 'Plays it');
        assert.deepStrictEqual(labels(), ['sound', 'speed']);
    });

    test('the Enum may load later, and change', () => {
        assert.strictEqual(registry.getMechanicByName('speed'), undefined);
        assert.deepStrictEqual(labels(), ['sound']);
        loadEnum('SPEED');
        assert.ok(registry.getMechanicByName('speed'));
        loadEnum('HASTE');
        assert.strictEqual(registry.getMechanicByName('speed'), undefined);
        assert.deepStrictEqual(labels(), ['sound', 'haste']);
    });

    test('the text of the value comes before that of the mechanic', () => {
        setEnum({ SPEED: { description: 'Faster' } });
        assert.strictEqual(registry.getMechanicByName('speed')?.description, 'Faster\n\nDoes it');
    });

    test('emptied datasets leave no names', () => {
        loadEnum('SPEED');
        assert.ok(registry.getMechanicByName('speed'));
        ScribeMechanicHandler.emptyDatasets();
        assert.strictEqual(registry.getMechanicByName('speed'), undefined);
    });

    test('other Object types do not get the names', () => {
        loadEnum('SPEED');
        assert.strictEqual(
            ScribeMechanicHandler.registry.mechanic.getMechanicByName('speed'),
            undefined
        );
    });
});
