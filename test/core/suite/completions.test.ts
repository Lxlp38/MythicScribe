import * as assert from 'assert';

import type { CompletionItem } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';

import { splitCursor } from '../cursorMarker';
import { defaultSettings } from '../defaultSettings';
import { shippedDatasets, useShippedFileTypes } from '../shippedDatasets';
import { completionsAt } from '../../../src/core/completions';
import { addComposedEnums, readComposedEnums } from '../../../src/core/datasets/composedEnums';
import { setConditionActions } from '../../../src/core/datasets/conditionActions';
import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import {
    initializeMetaKeywords,
    initializePlaceholders,
} from '../../../src/core/datasets/ScribePlaceholder';
import { setSchemaDatasets } from '../../../src/core/datasets/schemaDatasets';
import type { Mechanic } from '../../../src/core/datasets/types/Mechanic';
import type { SchemaDataset } from '../../../src/core/datasets/types/Schema';
import { getFileType, getNodeFileType } from '../../../src/core/fileType';
import {
    doubledSemicolonAt,
    setNodesForCompletions,
} from '../../../src/core/mechanicLineCompletions';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import { attributeAliasUsedInCompletions } from '../../../src/core/packageData';
import { setSettings } from '../../../src/core/settings';

/*
 * What can be written at a place of a Mechanic line, of a comment, or of a placeholder, as
 * `completionsAt` answers it. The cases are those that 05 pinned through the editor's providers.
 */

/** An item as the user sees it. */
interface Shown {
    /** With the description of its label in brackets, if it has one. */
    label: string;
    /** The text it puts in: its edit's, else its own, else its label. */
    insertText: string;
    /** The command it runs once inserted. */
    command?: string;
    /** What its edit replaces, when it has one: `line:column-line:column`. */
    range?: string;
}

const AGAIN = 'editor.action.triggerSuggest';

function plain(label: string, insertText = label): Shown {
    return { label, insertText };
}

function again(label: string, insertText = label): Shown {
    return { label, insertText, command: AGAIN };
}

function shown(item: CompletionItem): Shown {
    const label = item.labelDetails?.description
        ? `${item.label} (${item.labelDetails.description})`
        : item.label;
    const edit = item.textEdit && 'range' in item.textEdit ? item.textEdit : undefined;
    const result: Shown = { label, insertText: edit?.newText ?? item.insertText ?? item.label };
    if (item.command) {
        result.command = item.command.command;
    }
    if (edit) {
        const { start, end } = edit.range;
        result.range = `${start.line}:${start.character}-${end.line}:${end.character}`;
    }
    return result;
}

function byLabel(a: Shown, b: Shown): number {
    const key = (shown: Shown) => `${shown.label}\u0000${shown.insertText}`;
    return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
}

/** Where a request is made. */
interface Place {
    /** The character typed last; else the user asked for completions. */
    trigger?: string;
    /** The folder of the file below `MythicMobs/`: `Mobs/` if not given. */
    folder?: string;
    /** The columns of one indent in the editor: 2 if not given. */
    indent?: number;
}

function fileTypeIn(folder = 'Mobs/') {
    return getFileType(URI.file(`/srv/MythicMobs/${folder}completions.yml`).toString());
}

/** What the user is offered at the `|` of the text, sorted by label. */
function offered(textWithCursor: string, place: Place = {}): Shown[] {
    const { text, offset } = splitCursor(textWithCursor);
    const items =
        completionsAt(text, offset, fileTypeIn(place.folder), place.trigger, {
            indent: place.indent,
        }) ?? [];
    return items.map(shown).sort(byLabel);
}

function assertOffered(textWithCursor: string, place: Place, expected: Shown[]): void {
    assert.deepStrictEqual(offered(textWithCursor, place), [...expected].sort(byLabel));
}

function object(
    name: string,
    attributes: { name: string[]; enum?: string; inheritable?: boolean }[] = [],
    implementsTypes?: string[]
): Mechanic {
    return {
        plugin: 'CoreCompletions',
        class: name,
        name: [name],
        description: `the ${name}`,
        link: '',
        attributes: attributes.map((attribute) => ({
            description: '',
            default_value: '',
            ...attribute,
        })),
        ...(implementsTypes ? { implements: implementsTypes } : {}),
    };
}

const mobSchema: SchemaDataset = {
    Name: { type: 'string', description: '' },
    Skills: { type: 'list', of: 'mechanic', triggers: ['pinnedtrigger'], description: '' },
    Conditions: { type: 'list', of: 'condition', description: '' },
    AIGoalSelectors: { type: 'list', of: 'aigoal', description: '' },
    AITargetSelectors: { type: 'list', of: 'aitarget', description: '' },
    ConsumeEffects: { type: 'list', of: 'consumeeffect', description: '' },
};

const metaskillSchema: SchemaDataset = {
    Skills: { type: 'list', of: 'mechanic', description: '' },
    Conditions: { type: 'list', of: 'condition', description: '' },
};

const metaskillFile = URI.file('/srv/MythicMobs/Skills/core-metaskills.yml').toString();

const MECHANICS = [
    again('damage', 'damage{$0}'),
    again('message', 'message{$0}'),
    again('skill', 'skill{$0}'),
];
/** Conditions with no Attributes: their names alone. */
const CONDITIONS = [plain('incombat'), plain('onground')];
const COLORS = [plain('BLUE'), plain('RED')];

/** Under a Node of a mob file. */
const mob = (rows: string) => `Pinned:\n${rows}`;
/** In the list of mechanics of a mob, with the cursor at the end. */
const skills = (row: string) => mob(`  Skills:\n  - ${row}|`);
/** In the list of conditions of a mob, with the cursor at the end. */
const conditions = (row: string) => mob(`  Conditions:\n  - ${row}|`);
const SKILLS_FOLDER = { folder: 'Skills/' };

/** New registries with the objects of these tests, and these other mechanics. */
function useRegistries(...mechanics: Mechanic[]): void {
    ScribeMechanicHandler.replaceRegistries();
    const registry = ScribeMechanicHandler.registry;
    registry.mechanic.addMechanic(
        object('damage', [{ name: ['amount', 'a'] }, { name: ['type', 't'], enum: 'pinnedcolor' }]),
        object('skill', [{ name: ['skill', 's'] }, { name: ['conditions'], enum: 'conditions' }]),
        object('message', [{ name: ['message', 'm'] }]),
        ...mechanics
    );
    registry.condition.addMechanic(object('incombat'), object('onground'));
    registry.targeter.addMechanic(object('Self'), object('Target'));
    registry.trigger.addMechanic(
        object('onAttack', [], ['pinnedtrigger']),
        object('onUse', [], ['othertrigger'])
    );
    registry.aigoal.addMechanic(object('meleeattack'));
    registry.aitarget.addMechanic(object('attacker'));
    registry.consumeeffect.addMechanic(object('heal'));
}

suite('Completions', () => {
    suiteSetup(() => {
        setSettings(defaultSettings());
        getScribeEnumHandler().emptyDatasets();
        getScribeEnumHandler().addLambdaEnum('pinnedcolor', ['RED', 'BLUE']);
        setSchemaDatasets([
            { name: 'mob', data: mobSchema },
            { name: 'metaskill', data: metaskillSchema },
        ]);
        useShippedFileTypes();
        setConditionActions({
            true: { description: '' },
            cast: { description: '', argument: { type: 'enum', enum: 'metaskill' } },
        });

        useRegistries();

        const store = new NodeStore();
        store.replaceDocument(
            metaskillFile,
            getNodeFileType(metaskillFile)!,
            'Fireball:\n  Skills:\n  - damage{a=1}\nIcebolt:\n  Skills:\n  - damage{a=2}\n'
        );
        setNodesForCompletions(store);
        initializePlaceholders({
            'caster.name': { aliases: [], description: '', returnType: 'STRING' },
        });
        initializeMetaKeywords([
            { keyword: 'uppercase', originType: 'STRING', returnType: 'STRING', returnValue: '' },
            { keyword: 'abs', originType: 'INTEGER', returnType: 'INTEGER', returnValue: '' },
        ]);
    });
    suiteTeardown(() => {
        setNodesForCompletions(new NodeStore());
        initializePlaceholders({});
        initializeMetaKeywords([]);
        setConditionActions({});
        ScribeMechanicHandler.replaceRegistries();
        setSchemaDatasets([]);
        getScribeEnumHandler().emptyDatasets();
        setSettings(defaultSettings());
    });

    suite('Objects of a line', () => {
        test('after the dash of a mechanic list, the mechanics', () => {
            assertOffered(skills(''), { trigger: ' ' }, MECHANICS);
            assertOffered(skills(''), {}, MECHANICS);
            assertOffered(
                'Fireball:\n  Skills:\n  - |',
                { trigger: ' ', ...SKILLS_FOLDER },
                MECHANICS
            );
        });

        test('on typing the dash, nothing', () => {
            assertOffered(mob('  Skills:\n  -|'), { trigger: '-' }, []);
        });

        // Accepted, `  -` becomes `  - damage{}`.
        test('asked right after the dash, each mechanic puts a space before itself', () => {
            assertOffered(
                mob('  Skills:\n  -|'),
                {},
                MECHANICS.map((item) => ({
                    ...item,
                    insertText: ` ${item.insertText}`,
                    range: '2:3-2:3',
                }))
            );
        });

        test('asked after the start of a name, the mechanics', () => {
            assertOffered(skills('dam'), {}, MECHANICS);
        });

        test('after the name of a mechanic and a space, no mechanic', () => {
            assertOffered(skills('damage '), { trigger: ' ' }, [
                again('?'),
                again('@'),
                again('~'),
            ]);
        });

        test('in a comment, nothing', () => {
            assertOffered(mob('  Skills:\n  # - |'), { trigger: ' ' }, []);
        });

        test('in the list of an inline metaskill, the mechanics', () => {
            assertOffered(skills('skill{s=[\n    - '), { trigger: ' ' }, MECHANICS);
        });

        test('in a list of conditions in a value, the conditions', () => {
            assertOffered(skills('skill{conditions=[\n    - '), { trigger: ' ' }, CONDITIONS);
        });

        test('after the dash of each other Object type, its objects', () => {
            assertOffered(mob('  AIGoalSelectors:\n  - |'), { trigger: ' ' }, [
                plain('meleeattack'),
            ]);
            assertOffered(mob('  AITargetSelectors:\n  - |'), { trigger: ' ' }, [
                plain('attacker'),
            ]);
            assertOffered(mob('  ConsumeEffects:\n  - |'), { trigger: ' ' }, [plain('heal')]);
        });

        test('below a key that holds no lines, nothing', () => {
            assertOffered(mob('  Name:\n  - |'), { trigger: ' ' }, []);
        });

        // A Mechanic's completion is made at the first request, and every request offers it again.
        test('a second request gets the same items for the Mechanics', () => {
            const skillIn = () => {
                const { text, offset } = splitCursor(skills(''));
                return completionsAt(text, offset, fileTypeIn(), ' ')?.find(
                    ({ label }) => label === 'skill'
                );
            };
            const first = skillIn();
            assert.ok(first);
            assert.strictEqual(skillIn(), first);
        });

        test('a mechanic with two names, an item for each, with its description', () => {
            useRegistries({ ...object('heal', [{ name: ['amount'] }]), name: ['heal', 'h'] });
            try {
                const { text, offset } = splitCursor(skills(''));
                const heal = (completionsAt(text, offset, fileTypeIn(), ' ') ?? [])
                    .filter(({ detail }) => detail === 'the heal')
                    .map(({ label, insertText }) => `${label}=${insertText}`);
                assert.deepStrictEqual(heal, ['heal=heal{$0}', 'h=h{$0}']);
            } finally {
                useRegistries();
            }
        });

        test('a mechanic with no Attributes of its own, but some of its parent, gets braces', () => {
            const registry = ScribeMechanicHandler.registry;
            // Each child is added before its parent, one in another registry.
            registry.aigoal.addMechanic(
                { ...object('fromothers'), extends: 'mechanic:OtherParent' },
                { ...object('fromown'), extends: 'OwnParent' },
                { ...object('fromhidden'), extends: 'HiddenParent' }
            );
            registry.aigoal.addMechanic(
                object('OwnParent', [{ name: ['range'] }]),
                object('HiddenParent', [{ name: ['secret'], inheritable: false }])
            );
            registry.mechanic.addMechanic(object('OtherParent', [{ name: ['speed'] }]));
            try {
                assertOffered(mob('  AIGoalSelectors:\n  - |'), { trigger: ' ' }, [
                    plain('meleeattack'),
                    again('fromothers', 'fromothers{$0}'),
                    again('fromown', 'fromown{$0}'),
                    plain('fromhidden'),
                    again('OwnParent', 'OwnParent{$0}'),
                    again('HiddenParent', 'HiddenParent{$0}'),
                ]);
            } finally {
                useRegistries();
            }
        });

        test('a Shared name gets braces when one of its mechanics has Attributes', () => {
            const registry = ScribeMechanicHandler.registry;
            registry.consumeeffect.addMechanic({
                ...object('heal', [{ name: ['amount'] }]),
                plugin: 'Other',
            });
            registry.aitarget.addMechanic({ ...object('attacker'), plugin: 'Other' });
            try {
                assertOffered(mob('  ConsumeEffects:\n  - |'), { trigger: ' ' }, [
                    again('heal (shared by CoreCompletions and Other)', 'heal{$0}'),
                ]);
                assertOffered(mob('  AITargetSelectors:\n  - |'), { trigger: ' ' }, [
                    plain('attacker (shared by CoreCompletions and Other)', 'attacker'),
                ]);
            } finally {
                useRegistries();
            }
        });
    });

    suite('After the mechanic of a line', () => {
        const NEXT = [again('?'), again('@'), again('~')];

        test('a condition, a targeter and a trigger', () => {
            assertOffered(skills('damage{amount=1} '), { trigger: ' ' }, NEXT);
            assertOffered(skills('damage '), {}, NEXT);
        });

        test('in a metaskill file, no trigger', () => {
            assertOffered(
                'Fireball:\n  Skills:\n  - damage{amount=1} |',
                { trigger: ' ', ...SKILLS_FOLDER },
                [again('?'), again('@')]
            );
        });

        test('after a targeter, no other targeter; after a trigger, no other trigger', () => {
            assertOffered(skills('damage @self '), { trigger: ' ' }, [again('?'), again('~')]);
            assertOffered(skills('damage ~onAttack '), { trigger: ' ' }, [again('?'), again('@')]);
        });

        test('after an inline condition, only another condition', () => {
            assertOffered(skills('damage ?incombat '), { trigger: ' ' }, [again('?')]);
        });

        test('inside the braces, nothing', () => {
            assertOffered(skills('damage{a=1; '), { trigger: ' ' }, []);
        });
    });

    suite('Conditions', () => {
        const OPERATORS = [again('&&', '&& $0'), again('||', '|| $0')];
        const ACTIONS = [again('cast', 'cast $0'), again('true', 'true $0')];

        // `cast` takes a `metaskill`, which draws from every metaskill while the Datasets say so.
        suiteSetup(() =>
            addComposedEnums(
                getScribeEnumHandler(),
                readComposedEnums(shippedDatasets()).filter(({ name }) => name === 'metaskill')
            )
        );
        suiteTeardown(() => getScribeEnumHandler().enums.delete('metaskill'));

        test('after the dash, the conditions and a bracket', () => {
            const expected = [again('(', '( $0 )'), ...CONDITIONS];
            assertOffered(conditions(''), { trigger: ' ' }, expected);
            assertOffered(conditions(''), {}, expected);
        });

        test('after a condition, the actions and the operators', () => {
            assertOffered(conditions('incombat '), { trigger: ' ' }, [...ACTIONS, ...OPERATORS]);
            assertOffered(conditions('incombat{} '), { trigger: ' ' }, [...ACTIONS, ...OPERATORS]);
            assertOffered(conditions('( incombat ) '), { trigger: ' ' }, [
                ...ACTIONS,
                ...OPERATORS,
            ]);
        });

        test('after an action, the operators', () => {
            assertOffered(conditions('incombat true '), { trigger: ' ' }, OPERATORS);
        });

        test('after an action that takes a metaskill, the metaskills', () => {
            assertOffered(conditions('incombat cast '), { trigger: ' ' }, [
                again('Fireball', 'Fireball $0'),
                again('Icebolt', 'Icebolt $0'),
            ]);
        });

        test('in an open bracket, both brackets and the conditions', () => {
            assertOffered(conditions('( '), { trigger: ' ' }, [
                again('(', '( $0 )'),
                again(')', ') $0'),
                ...CONDITIONS,
            ]);
            assertOffered(conditions('incombat && '), { trigger: ' ' }, [
                again('(', '( $0 )'),
                ...CONDITIONS,
            ]);
        });

        test('on typing the bracket, in a comment, or in the braces, nothing', () => {
            assertOffered(conditions('('), { trigger: '(' }, []);
            assertOffered(mob('  Conditions:\n  # - |'), { trigger: ' ' }, []);
            assertOffered(conditions('incombat{'), {}, []);
        });

        test('in a list of mechanics, no condition grammar', () => {
            assertOffered(skills('damage{} '), { trigger: ' ' }, [
                again('?'),
                again('@'),
                again('~'),
            ]);
        });
    });

    suite('Targeters', () => {
        const TARGETERS = [plain('Self'), plain('Target')];

        test('after `@`, the targeters', () => {
            assertOffered(skills('damage @'), { trigger: '@' }, TARGETERS);
            assertOffered(skills('damage @Se'), {}, TARGETERS);
        });

        test('in a list of conditions, nothing', () => {
            assertOffered(conditions('incombat @'), { trigger: '@' }, []);
        });
    });

    suite('Triggers', () => {
        const TRIGGERS = [again('onAttack', 'onAttack $0')];

        test('after `~`, the triggers of the types that the key runs on', () => {
            assertOffered(skills('damage ~'), { trigger: '~' }, TRIGGERS);
            assertOffered(skills('damage ~'), {}, TRIGGERS);
        });

        test('in a list of conditions, or in a metaskill file, nothing', () => {
            assertOffered(conditions('incombat ~'), { trigger: '~' }, []);
            assertOffered(
                'Fireball:\n  Skills:\n  - damage ~|',
                { trigger: '~', ...SKILLS_FOLDER },
                []
            );
        });
    });

    suite('Inline conditions', () => {
        test('after `?`, the conditions and what can follow it', () => {
            assertOffered(skills('damage ?'), { trigger: '?' }, [
                again('!'),
                again('~'),
                again('~!'),
                ...CONDITIONS,
            ]);
        });

        test('after `?~`, the conditions and `!`, and the triggers too', () => {
            assertOffered(skills('damage ?~'), { trigger: '~' }, [
                again('!'),
                ...CONDITIONS,
                again('onAttack', 'onAttack $0'),
            ]);
        });

        test('after `?!` or `?~!`, the conditions', () => {
            assertOffered(skills('damage ?!'), { trigger: '!' }, CONDITIONS);
            assertOffered(skills('damage ?~!'), { trigger: '!' }, CONDITIONS);
        });

        test('asked in the name of an inline condition, the conditions', () => {
            assertOffered(skills('damage ?inc'), {}, CONDITIONS);
        });

        test('after a `?` or `!` not at the start of a word, nothing', () => {
            assertOffered(skills('damage{a=?'), { trigger: '?' }, []);
            assertOffered(skills('damage !'), { trigger: '!' }, []);
        });

        test('in a list of conditions, nothing', () => {
            assertOffered(conditions('incombat ?'), { trigger: '?' }, []);
        });
    });

    suite('Metaskills', () => {
        test('after `=[`, an inline metaskill, one indent of the editor deeper', () => {
            assertOffered(skills('skill{s=['), { trigger: '[' }, [
                again('Inline Metaskill', '\n  - $0\n  '),
            ]);
            assertOffered(skills('skill{s=['), { trigger: '[', indent: 4 }, [
                again('Inline Metaskill', '\n    - $0\n    '),
            ]);
        });

        test('after `=[` in a list of conditions, nothing', () => {
            assertOffered(conditions('skill{s=['), { trigger: '[' }, []);
        });

        test('after `skill:`, the metaskills', () => {
            assertOffered(skills('skill:'), { trigger: ':' }, [
                again('Fireball', 'Fireball{$0}'),
                again('Icebolt', 'Icebolt{$0}'),
            ]);
        });

        test('after another mechanic and `:`, or in a list of conditions, nothing', () => {
            assertOffered(skills('damage:'), { trigger: ':' }, []);
            assertOffered(conditions('skill:'), { trigger: ':' }, []);
        });
    });

    suite('Attributes', () => {
        const ATTRIBUTES = [plain('amount, a', 'amount='), again('type, t', 'type=')];

        test('after the brace, the attributes of the mechanic', () => {
            assertOffered(skills('damage{'), { trigger: '{' }, ATTRIBUTES);
        });

        test('after `;`, the attributes of the mechanic', () => {
            assertOffered(skills('damage{amount=1;'), { trigger: ';' }, ATTRIBUTES);
            assertOffered(skills('damage{amount=1;'), {}, ATTRIBUTES);
        });

        test('asked at the start of the row below the brace, the attributes', () => {
            assertOffered(skills('damage{\n'), {}, ATTRIBUTES);
        });

        test('asked at the start of the row below the brace, with CRLF rows, the attributes', () => {
            assertOffered(skills('damage{\n').replace(/\n/g, '\r\n'), {}, ATTRIBUTES);
        });

        test('after a second `;`, or a `;` after the brace, nothing', () => {
            assertOffered(skills('damage{amount=1;;'), { trigger: ';' }, []);
            assertOffered(skills('damage{;'), { trigger: ';' }, []);
        });

        test('with no key above, or an unknown mechanic, nothing', () => {
            assertOffered(mob('  - damage{|'), { trigger: '{' }, []);
            assertOffered(skills('nosuch{'), { trigger: '{' }, []);
        });

        suite('by attributeAliasUsedInCompletions', () => {
            suiteSetup(() =>
                useRegistries(
                    object('aura', [{ name: ['radius', 'r', 'rad'] }]),
                    object('nameless', [{ name: [] }, { name: ['radius', 'r'] }])
                )
            );
            suiteTeardown(() => {
                useRegistries();
                setSettings(defaultSettings());
            });

            const bySetting: Record<attributeAliasUsedInCompletions, Shown[]> = {
                main: [plain('radius, r, rad', 'radius=')],
                shorter: [plain('r, radius, rad', 'r=')],
                longer: [plain('radius, r, rad', 'radius=')],
            };
            for (const setting of attributeAliasUsedInCompletions) {
                test(`${setting}: the name it inserts comes first`, () => {
                    setSettings(
                        defaultSettings({ attributeAliasUsedInCompletions: () => setting })
                    );
                    const expected = bySetting[setting];
                    assertOffered(skills('aura{'), { trigger: '{' }, expected);
                });
            }

            test('none set: the names in their order', () => {
                setSettings(defaultSettings({ attributeAliasUsedInCompletions: () => undefined }));
                assertOffered(skills('aura{'), { trigger: '{' }, bySetting.main);
            });

            test('an attribute with no names is left out', () => {
                setSettings(defaultSettings({ attributeAliasUsedInCompletions: () => 'shorter' }));
                assertOffered(skills('nameless{'), { trigger: '{' }, [plain('r, radius', 'r=')]);
            });
        });
    });

    suite('A second `;`', () => {
        /** What goes before the completions answer at the `|`, as `line:column-line:column`. */
        function removed(textWithCursor: string, trigger?: string): string | undefined {
            const { text, offset } = splitCursor(textWithCursor);
            const range = doubledSemicolonAt(text, offset, fileTypeIn(), trigger);
            return (
                range &&
                `${range.start.line}:${range.start.character}-${range.end.line}:${range.end.character}`
            );
        }

        test('in the braces of an object, it goes', () => {
            assert.strictEqual(removed(skills('damage{amount=1;;'), ';'), '2:20-2:21');
            assert.strictEqual(removed(skills('damage{;'), ';'), '2:11-2:12');
            assert.strictEqual(removed(skills('damage{amount=1;;')), '2:20-2:21');
        });

        test('after one `;`, or outside braces, or in a comment, nothing goes', () => {
            assert.strictEqual(removed(skills('damage{amount=1;'), ';'), undefined);
            assert.strictEqual(removed(mob('  Name: a;;|'), ';'), undefined);
            assert.strictEqual(removed(mob('  Skills:\n  # - damage{;;|'), ';'), undefined);
        });
    });

    suite('Attribute values', () => {
        test('after `=` or `,`, the values of the Enum of the attribute', () => {
            assertOffered(skills('damage{type='), { trigger: '=' }, COLORS);
            assertOffered(skills('damage{type=RED,'), { trigger: ',' }, COLORS);
            assertOffered(skills('damage{type=R'), {}, COLORS);
        });

        test('after an attribute with no Enum, nothing', () => {
            assertOffered(skills('damage{amount='), { trigger: '=' }, []);
        });
    });

    suite('Which keys hold mechanic lines', () => {
        test('in a file with a type, only its Schema says', () => {
            assertOffered(mob('  Skills:\n  - |'), { trigger: ' ' }, MECHANICS);
            assertOffered(mob('  Other:\n  - |'), { trigger: ' ' }, []);
        });

        test('in a file with no type, no key holds them', () => {
            for (const key of Object.keys(mobSchema).filter((key) => key !== 'Name')) {
                assertOffered(mob(`  ${key}:\n  - |`), { trigger: ' ', folder: '' }, []);
            }
        });
    });

    suite('Placeholders', () => {
        const ROOTS = [again('caster', 'caster.'), again('placeholder', 'placeholder.')];

        test('after `<`, the first segments', () => {
            assertOffered(skills('message{m=<'), { trigger: '<' }, ROOTS);
        });

        test('after a placeholder and `.`, typed or asked, its Meta keywords', () => {
            const KEYWORDS = [again('uppercase', 'uppercase.'), plain('uppercase>')];
            assertOffered(skills('message{m=<caster.name.'), { trigger: '.' }, KEYWORDS);
            assertOffered(skills('message{m=<caster.name.'), {}, KEYWORDS);
        });

        test('after a `.` outside a placeholder, nothing', () => {
            assertOffered(mob('  Speed: 0.|'), { trigger: '.' }, []);
        });

        test('in a comment, nothing', () => {
            assertOffered(mob('  # <|'), { trigger: '<' }, []);
            assertOffered(mob('  # <|'), {}, []);
        });
    });

    suite('Comment tags', () => {
        const TAGS = [
            plain('author', 'author $0'),
            plain('extend', 'extend ${1|damage,skill,message|}'),
            plain('link', 'link $0'),
            plain('mechanic', 'mechanic $0'),
            plain(
                'param',
                'param {${1|Comma-Separated list of values,pinnedcolor|}} ${2:paramName} - ${3:description}'
            ),
            plain('plugin', 'plugin $0'),
        ];

        test('after `# @` in a metaskill file, the tags', () => {
            assertOffered('Fireball:\n# @|', { trigger: '@', ...SKILLS_FOLDER }, TAGS);
        });

        test('in a mob file, or not right after `# `, nothing', () => {
            assertOffered(mob('# @|'), { trigger: '@' }, []);
            assertOffered('Fireball:\n#  @|', { trigger: '@', ...SKILLS_FOLDER }, []);
        });
    });

    suite('Line comment', () => {
        const check = (name: string) => ({ ...plain(name), range: '1:35-1:35' });
        const CHECKS = [
            check('disabled-plugin-name'),
            check('duplicate-entry'),
            check('duplicate-template'),
            check('missing-node'),
            check('unknown-name'),
        ];

        test('after the tag, the Checks', () => {
            assertOffered(mob('  # mythicscribe-disable-next-line |'), { trigger: ' ' }, CHECKS);
        });

        test('after a comma, the Checks that the comment does not name yet, over the name', () => {
            assertOffered(
                mob('  # mythicscribe-disable-next-line missing-node,unk|'),
                { trigger: ',' },
                CHECKS.filter(({ label }) => label !== 'missing-node').map((shown) => ({
                    ...shown,
                    range: '1:48-1:51',
                }))
            );
        });

        test('in a name, the Checks over the whole name, not the next one', () => {
            assertOffered(
                mob('  # mythicscribe-disable-next-line un|known-name, missing-node'),
                {},
                CHECKS.filter(({ label }) => label !== 'missing-node').map((shown) => ({
                    ...shown,
                    range: '1:35-1:47',
                }))
            );
        });

        test('each says what its Check reports', () => {
            const { text, offset } = splitCursor(mob('  # mythicscribe-disable-next-line |'));
            const items = completionsAt(text, offset, fileTypeIn(), ' ') ?? [];
            const missing = items.find((item) => item.label === 'missing-node');
            assert.match(JSON.stringify(missing?.documentation), /no file defines/);
        });

        test('in another comment, or in a file with no Nodes, nothing', () => {
            assertOffered(mob('  # a comment |'), { trigger: ' ' }, []);
            assertOffered(
                '# mythicscribe-disable-next-line |',
                { trigger: ' ', folder: 'NoSuchFolder/' },
                []
            );
        });
    });

    test('asked with no trigger, each place answers as its family does on its trigger', () => {
        const places: [string, Place, string][] = [
            ['Fireball:\n# @|', SKILLS_FOLDER, '@'],
            [mob('  # mythicscribe-disable-next-line |'), {}, ' '],
            [skills('message{m=<'), {}, '<'],
            [skills('damage @'), {}, '@'],
            [mob('  |'), {}, '\n'],
        ];
        for (const [text, place, trigger] of places) {
            const onTrigger = offered(text, { ...place, trigger });
            assert.notDeepStrictEqual(onTrigger, [], text);
            assert.deepStrictEqual(offered(text, place), onTrigger, text);
        }
    });
});
