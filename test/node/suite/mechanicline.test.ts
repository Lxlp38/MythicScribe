import * as assert from 'assert';

import * as vscode from 'vscode';

import { splitCursor } from '../../core/cursorMarker';
import { shippedDatasets, useShippedFileTypes } from '../../core/shippedDatasets';
import { addComposedEnums, readComposedEnums } from '../../../src/core/datasets/composedEnums';
import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { Mechanic } from '../../../src/core/datasets/types/Mechanic';
import { CursorLocationAction } from '../../../src/common/cursorLocationActions/cursorLocationAction';
import {
    keysOfLines,
    linesOfKeys,
    MechanicLineHere,
    readMechanicLine,
} from '../../../src/core/mechanicLine';
import { lineObjectTypes, type LineObjectType } from '../../../src/core/datasets/types/Schema';

type Registry = keyof typeof ScribeMechanicHandler.registry;

const linesOfKey: Record<string, LineObjectType> = {
    Skills: 'mechanic',
    Conditions: 'condition',
    AIGoalSelectors: 'aigoal',
    AITargetSelectors: 'aitarget',
    ConsumeEffects: 'consumeeffect',
};

/** What the module reads at the `|` in the text. */
function hereAt(textWithCursor: string): MechanicLineHere | undefined {
    const { text, offset } = splitCursor(textWithCursor);
    return readMechanicLine(text, offset, (key) => linesOfKey[key]);
}

/**
 * The same, in one line: `object <type>:<name>`, or `attribute|value <type>:<object>.<attribute>`.
 * The type is `-` if unknown.
 */
function read(textWithCursor: string): string {
    const here = hereAt(textWithCursor);
    if (!here) {
        return 'nothing';
    }
    const object = here.object && `${here.object.type ?? '-'}:${here.object.name}`;
    switch (here.on) {
        case 'object':
            return `object ${object}`;
        case 'attribute':
        case 'value':
            return `${here.on} ${object}.${here.attribute!.name}`;
        default:
            return here.on;
    }
}

/** An object of the registry, with attributes by their names. An attribute `x:enum` has that Enum. */
function addObject(registry: Registry, names: string[], attributes: string[] = []) {
    const object: Mechanic = {
        plugin: 'MythicMobs',
        class: `${registry}-${names[0]}`,
        name: names,
        description: '',
        link: '',
        attributes: attributes.map((attribute) => {
            const [name, enumName] = attribute.split(':');
            return {
                name: name.split('|'),
                description: '',
                default_value: '',
                ...(enumName ? { type: 'enum' as const, enum: enumName } : {}),
            };
        }),
    };
    return ScribeMechanicHandler.registry[registry].addMechanic(object);
}

async function addObjects() {
    ScribeMechanicHandler.emptyDatasets();
    await addObject('mechanic', ['damage'], ['amount|a']);
    await addObject('mechanic', ['skill'], ['skill|s', 'conditions:conditions']);
    await addObject('mechanic', ['aura'], ['components:auracomponents', 'ontick:metaskill']);
    await addObject('targeter', ['PlayersInRadius', 'PIR'], ['radius|r', 'conditions:conditions']);
    await addObject('targeter', ['Self']);
    await addObject('trigger', ['onTimer']);
    await addObject('condition', ['incombat']);
    await addObject('condition', ['health'], ['health|h', 'inclusive']);
    await addObject('aigoal', ['meleeattack'], ['speed']);
    await addObject('aitarget', ['players']);
    await addObject('consumeeffect', ['sound'], ['sound']);
    await addObject('auracomponent', ['shield'], ['amount']);
}

/** What a hover says at the `|` in the text: `mechanic <class>` or `attribute <name>`. */
async function hoverAt(textWithCursor: string): Promise<string | null | undefined> {
    const { text, offset } = splitCursor(textWithCursor);
    const document = await vscode.workspace.openTextDocument({
        language: 'yaml',
        content: text,
    });
    return CursorLocationAction.forSchema<string>(
        document,
        document.positionAt(offset),
        {},
        {
            fileElementFunction: (key) => `key ${key}`,
            attributeFunction: async (attribute) => `attribute ${attribute.name[0]}`,
            mechanicFunction: async (mechanic) => `mechanic ${mechanic.class}`,
        },
        (key) => linesOfKey[key]
    );
}

// The module reads plain text: no document, no editor.
suite('Reading a mechanic line', () => {
    // An Enum named after a kind of Node, such as `metaskill`, names that kind while the
    // Datasets in use say so.
    suiteSetup(() => {
        useShippedFileTypes();
        return addObjects();
    });
    suiteTeardown(() => ScribeMechanicHandler.emptyDatasets());

    suite('The key above decides what the first word is', () => {
        test('each kind of key', () => {
            assert.strictEqual(read('Skills:\n- dam|age{a=1}'), 'object mechanic:damage');
            assert.strictEqual(read('Conditions:\n- incom|bat true'), 'object condition:incombat');
            assert.strictEqual(
                read('AIGoalSelectors:\n- melee|attack{speed=1}'),
                'object aigoal:meleeattack'
            );
            assert.strictEqual(read('AITargetSelectors:\n- play|ers'), 'object aitarget:players');
            assert.strictEqual(
                read('ConsumeEffects:\n- sou|nd{sound=a}'),
                'object consumeeffect:sound'
            );
        });

        test('the key is found above lines of other entries and comments', () => {
            assert.strictEqual(
                read('Mob:\n  Skills:\n  - damage{a=1}\n  # a comment\n\n  - sk|ill{s=x}'),
                'object mechanic:skill'
            );
        });

        test('under a key that holds no lines, the first word has no type', () => {
            const here = hereAt('Options:\n- dam|age{a=1}');
            assert.strictEqual(here?.lines, undefined);
            assert.strictEqual(read('Options:\n- dam|age{a=1}'), 'object -:damage');
            assert.strictEqual(here?.object?.mechanic, undefined);
        });

        test('with no key above, the first word has no type', () => {
            assert.strictEqual(read('- dam|age{a=1}'), 'object -:damage');
        });

        test('on the key itself there is no mechanic line', () => {
            assert.strictEqual(read('Skil|ls:\n- damage'), 'nothing');
        });

        test('the value of a key on its row holds no lines, but its objects are read', () => {
            const here = hereAt('Skills:\n- damage\nDisguise: player{sk|in=x}');
            assert.strictEqual(here?.key, 'Disguise');
            assert.strictEqual(here?.lines, undefined);
            assert.strictEqual(
                read('Skills:\n- damage\nDisguise: player{sk|in=x}'),
                'attribute -:player.skin'
            );
        });

        test('the line knows what the key above holds', () => {
            assert.strictEqual(hereAt('Mob:\n  Conditions:\n  - incombat|')?.lines, 'condition');
            assert.strictEqual(hereAt('Mob:\n  Conditions:\n  - incombat|')?.key, 'Conditions');
        });
    });

    suite('Targeters, triggers and inline conditions', () => {
        test('are read on every kind of line', () => {
            for (const key of ['Skills', 'Conditions', 'AIGoalSelectors']) {
                const line = `${key}:\n- x{a=1} @PIR{r=1} ~onTimer:20 ?incombat ?!incombat ?~!incombat`;
                const at = (word: string, inWord: number) => {
                    const offset = line.indexOf(word) + inWord;
                    return read(line.slice(0, offset) + '|' + line.slice(offset));
                };
                assert.strictEqual(at('@PIR', 2), 'object targeter:PIR', key);
                assert.strictEqual(at('~onTimer', 3), 'object trigger:onTimer', key);
                assert.strictEqual(at('?incombat', 3), 'object inlinecondition:incombat', key);
                assert.strictEqual(at('?!incombat', 3), 'object inlinecondition:incombat', key);
                assert.strictEqual(at('?~!incombat', 5), 'object inlinecondition:incombat', key);
            }
        });

        test('find what the dataset says about them', () => {
            const here = hereAt('Conditions:\n- incombat @P|IR{r=1}');
            assert.strictEqual(here?.object?.mechanic?.class, 'targeter-PlayersInRadius');
            const inline = hereAt('AIGoalSelectors:\n- meleeattack ?incomb|at');
            assert.strictEqual(inline?.object?.mechanic?.class, 'condition-incombat');
        });

        test('a targeter in a value', () => {
            assert.strictEqual(read('Skills:\n- skill{s=@Se|lf}'), 'object targeter:Self');
            assert.strictEqual(read('Skills:\n- skill{s=@PIR{r|=2}}'), 'attribute targeter:PIR.r');
        });

        test('words that are not objects are just the line', () => {
            assert.strictEqual(read('Skills:\n- damage{a=1} @Self 0.|5'), 'line');
            assert.strictEqual(read('Conditions:\n- incombat tr|ue'), 'line');
        });

        test('the words of a condition joined with && or ||', () => {
            assert.strictEqual(
                read('Conditions:\n- (incombat && heal|th{h=1}) true'),
                'object condition:health'
            );
            // The cursor is written with `|`, so it is placed by hand here.
            const text = 'Conditions:\n- incombat || health';
            const here = readMechanicLine(text, text.length - 2, (key) => linesOfKey[key]);
            assert.strictEqual(here?.object?.type, 'condition');
            assert.strictEqual(here?.object?.name, 'health');
        });

        test('the objects of the entry before the cursor', () => {
            const objects = (textWithCursor: string) =>
                hereAt(textWithCursor)?.objects?.map(({ type, name }) => `${type}:${name}`);
            assert.deepStrictEqual(objects('Skills:\n- damage{a=1} @PIR{r=1} ~onTimer:20 |'), [
                'mechanic:damage',
                'targeter:PIR',
                'trigger:onTimer',
            ]);
            assert.deepStrictEqual(objects('Skills:\n- damage{a=1} ?incombat |'), [
                'mechanic:damage',
                'inlinecondition:incombat',
            ]);
            // Only the entry the cursor is in, over several rows.
            assert.deepStrictEqual(objects('Skills:\n- damage @Self\n- skill{s=x}\n  @PIR |'), [
                'mechanic:skill',
                'targeter:PIR',
            ]);
        });
    });

    suite('Attributes', () => {
        test('the name or the value of an attribute', () => {
            assert.strictEqual(
                read('Skills:\n- damage{am|ount=1}'),
                'attribute mechanic:damage.amount'
            );
            assert.strictEqual(
                read('Skills:\n- damage{amount=1|0}'),
                'value mechanic:damage.amount'
            );
            assert.strictEqual(
                read('Skills:\n- damage{amount=1;a|=2} @Self'),
                'attribute mechanic:damage.a'
            );
        });

        test('B20: a space after `;`', () => {
            assert.strictEqual(
                read('Conditions:\n- health{h=1; incl|usive=true}'),
                'attribute condition:health.inclusive'
            );
            assert.strictEqual(
                read('Conditions:\n- health{h=1; inclusive=tr|ue}'),
                'value condition:health.inclusive'
            );
        });

        test('find what the dataset says about them', () => {
            const here = hereAt('Skills:\n- damage{a|=1}');
            assert.deepStrictEqual(here?.attribute?.attribute?.name, ['amount', 'a']);
        });

        test('a value with a quote, braces or a list', () => {
            assert.strictEqual(
                read('Skills:\n- skill{s="a;b}c";a|=1}'),
                'attribute mechanic:skill.a'
            );
            assert.strictEqual(
                read('Skills:\n- skill{s=<caster.var.{x}>;a|=1}'),
                'attribute mechanic:skill.a'
            );
            assert.strictEqual(read('Skills:\n- skill{s=a,b,|c}'), 'value mechanic:skill.s');
        });

        test('after the braces, the line goes on', () => {
            assert.strictEqual(read('Skills:\n- damage{a=1} @PIR{r=1} |'), 'line');
        });
    });

    suite('Unfinished lines', () => {
        test('a name being written', () => {
            assert.strictEqual(read('Skills:\n- dam|'), 'object mechanic:dam');
            assert.strictEqual(read('Skills:\n- |'), 'object mechanic:');
            assert.strictEqual(read('Skills:\n-|'), 'object mechanic:');
            assert.strictEqual(read('Skills:\n- damage{a=1} @|'), 'object targeter:');
        });

        test('an attribute being written', () => {
            assert.strictEqual(read('Skills:\n- damage{|'), 'attribute mechanic:damage.');
            assert.strictEqual(read('Skills:\n- damage{a=1;|'), 'attribute mechanic:damage.');
            assert.strictEqual(read('Skills:\n- damage{a=|'), 'value mechanic:damage.a');
            assert.strictEqual(read('Skills:\n- damage{a=1,|'), 'value mechanic:damage.a');
        });

        test('an unclosed line does not hold the lines below', () => {
            assert.strictEqual(read('Skills:\n- damage{a=1\n- sk|ill'), 'object mechanic:skill');
        });

        test('lines over several rows', () => {
            const line = 'Skills:\n- damage{\n    amount=1;\n    a=2\n  } @Self';
            const at = (word: string) => {
                const offset = line.indexOf(word) + 1;
                return read(line.slice(0, offset) + '|' + line.slice(offset));
            };
            assert.strictEqual(at('a=2'), 'attribute mechanic:damage.a');
            assert.strictEqual(at('amount'), 'attribute mechanic:damage.amount');
            assert.strictEqual(at('@Self'), 'object targeter:Self');
        });

        test('Windows line ends', () => {
            assert.strictEqual(
                read('Skills:\r\n- damage{\r\n    a|=2\r\n  }'),
                'attribute mechanic:damage.a'
            );
        });
    });

    suite('Lists in a value', () => {
        // `ontick` takes a `metaskill`, which draws from every metaskill while the Datasets say so.
        suiteSetup(() =>
            addComposedEnums(
                getScribeEnumHandler(),
                readComposedEnums(shippedDatasets()).filter(({ name }) => name === 'metaskill')
            )
        );
        suiteTeardown(() => getScribeEnumHandler().enums.delete('metaskill'));

        test('a list of conditions holds conditions', () => {
            assert.strictEqual(
                read('Skills:\n- skill{conditions=[\n  - incom|bat true\n  - health{h=1}\n]}'),
                'object condition:incombat'
            );
            assert.strictEqual(
                read('Skills:\n- skill{conditions=[ - incombat true - health{h|=1} ]}'),
                'attribute condition:health.h'
            );
            assert.strictEqual(
                read('Conditions:\n- incombat @PIR{conditions=[ - heal|th ]}'),
                'object condition:health'
            );
        });

        test('a list of aura components holds aura components', () => {
            assert.strictEqual(
                read('Skills:\n- aura{components=[ - shi|eld{amount=1} ]}'),
                'object auracomponent:shield'
            );
            assert.strictEqual(
                read('Skills:\n- aura{components=[ - shield{amo|unt=1} ]}'),
                'attribute auracomponent:shield.amount'
            );
        });

        test('a list of metaskills holds mechanics', () => {
            assert.strictEqual(
                read('Skills:\n- aura{ontick=[ - dam|age{a=1} ]}'),
                'object mechanic:damage'
            );
            assert.strictEqual(
                read('Skills:\n- aura{ontick=[ - damage{a=1} @Se|lf ]; components=[]}'),
                'object targeter:Self'
            );
        });

        test('a list of an attribute that no Dataset knows holds mechanics', () => {
            assert.strictEqual(
                read('Conditions:\n- incombat @PIR{foo=[ - dam|age{a=1} @Self ]}'),
                'object mechanic:damage'
            );
            assert.strictEqual(
                read('Skills:\n- nothing{foo=[ - dam|age{a=1} @Self ]}'),
                'object mechanic:damage'
            );
        });

        test('the list of a known attribute that holds no lines holds no Object type', () => {
            assert.strictEqual(
                read('Conditions:\n- incombat @PIR{r=[ - dam|age{a=1} ]}'),
                'object -:damage'
            );
        });

        test('after the list, the value and the line go on', () => {
            assert.strictEqual(
                read('Skills:\n- aura{ontick=[ - damage{a=1} ]; compo|nents=[]}'),
                'attribute mechanic:aura.components'
            );
            assert.strictEqual(
                read('Skills:\n- aura{ontick=[ - damage{a=1} ]} @Se|lf'),
                'object targeter:Self'
            );
        });
    });

    suite('skill: names', () => {
        test('are of the skill mechanic, and name a metaskill', () => {
            const here = hereAt('Skills:\n- skill:Fire|ball{s=1}');
            assert.strictEqual(here?.object?.name, 'skill:Fireball');
            assert.strictEqual(here?.object?.mechanic?.class, 'mechanic-skill');
            assert.strictEqual(here?.object?.metaskill, 'Fireball');
            assert.strictEqual(
                read('Skills:\n- skill:Fire-ball{s|=1}'),
                'attribute mechanic:skill:Fire-ball.s'
            );
            assert.strictEqual(
                hereAt('Skills:\n- skill:Fireball{s|=1}')?.attribute?.attribute?.name[0],
                'skill'
            );
        });

        test('a plain mechanic names no metaskill', () => {
            assert.strictEqual(hereAt('Skills:\n- dam|age')?.object?.metaskill, undefined);
        });
    });

    test('the place of the name under the cursor', () => {
        const text = 'Skills:\n- damage{amount=1} @PIR';
        const object = readMechanicLine(
            text,
            text.indexOf('PIR') + 1,
            (key) => linesOfKey[key]
        )?.object;
        assert.deepStrictEqual([object?.start, object?.end], [text.indexOf('PIR'), text.length]);
        const attribute = readMechanicLine(
            text,
            text.indexOf('amount'),
            (key) => linesOfKey[key]
        )?.attribute;
        assert.deepStrictEqual(
            [attribute?.start, attribute?.end],
            [text.indexOf('amount'), text.indexOf('=')]
        );
    });
});

// Only the Schema of a file type says which keys hold lines; the extension runs on its data here.
suite('The keys that hold lines', () => {
    /** A file type whose Schema has one key of mechanic lines. */
    const typed = {
        lineKeys: (lines: LineObjectType) => (lines === 'mechanic' ? ['OnlySchema'] : []),
    };

    test('in a file with a type, only its Schema counts', () => {
        assert.deepStrictEqual(keysOfLines(typed, 'mechanic'), ['OnlySchema']);
        assert.strictEqual(linesOfKeys(typed)('OnlySchema'), 'mechanic');
        assert.strictEqual(linesOfKeys(typed)('Skills'), undefined);
    });

    test('in a file with no type, no key holds lines', () => {
        for (const lines of lineObjectTypes) {
            assert.deepStrictEqual(keysOfLines(undefined, lines), [], lines);
        }
        for (const key of ['Skills', 'Conditions', 'AIGoalSelectors', 'OnlySchema']) {
            assert.strictEqual(linesOfKeys(undefined)(key), undefined, key);
        }
    });
});

suite('Hover on a mechanic line', () => {
    suiteSetup(addObjects);
    suiteTeardown(() => ScribeMechanicHandler.emptyDatasets());

    test('a targeter, a trigger and an inline condition under AI goals', async () => {
        assert.strictEqual(
            await hoverAt('AIGoalSelectors:\n- meleeattack{speed=1} @P|IR ~onTimer ?incombat'),
            'mechanic targeter-PlayersInRadius'
        );
        assert.strictEqual(
            await hoverAt('AIGoalSelectors:\n- meleeattack{speed=1} @PIR ~onTi|mer ?incombat'),
            'mechanic trigger-onTimer'
        );
        assert.strictEqual(
            await hoverAt('AIGoalSelectors:\n- meleeattack{speed=1} @PIR ~onTimer ?incom|bat'),
            'mechanic condition-incombat'
        );
    });

    test('a targeter and its attribute under Conditions', async () => {
        assert.strictEqual(
            await hoverAt('Conditions:\n- incombat @Se|lf'),
            'mechanic targeter-Self'
        );
        assert.strictEqual(await hoverAt('Conditions:\n- incombat @PIR{r|=4}'), 'attribute radius');
    });

    test('B20: an attribute after a space after `;` under Conditions', async () => {
        assert.strictEqual(
            await hoverAt('Conditions:\n- health{h=1; incl|usive=true}'),
            'attribute inclusive'
        );
    });
});
