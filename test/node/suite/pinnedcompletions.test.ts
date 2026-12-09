import * as assert from 'assert';

import * as vscode from 'vscode';
import * as sinon from 'sinon';
import { URI } from 'vscode-uri';

import { ConfigProvider, extensionSettings } from '../../../src/common/providers/configProvider';
import { nodeStore } from '../../../src/common/providers/nodeStoreProvider';
import { registerProviders } from '../../../src/common/providers/registerProviders';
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
import { getNodeFileType } from '../../../src/core/fileType';
import { setSettings } from '../../../src/core/settings';
import { useShippedFileTypes } from '../../core/shippedDatasets';
import { newFile } from '../editorProviders';

/*
 * The completions that users get today, at each kind of place, through every completion provider
 * that `registerProviders` registers, asked as VS Code asks them. They pin the move of every
 * completion into the core: they stay as they are until the core's tests cover the same places.
 * The Datasets are those of this file, so that new data cannot change what they check.
 */

/** An item as the user sees it. */
interface Shown {
    /** With the description of its label in brackets, if it has one. */
    label: string;
    /** As a snippet's text; the label, when the item gives none. */
    insertText: string;
    /** The command it runs once inserted. */
    command?: string;
    /** What it replaces, when it says: `line:column-line:column`. */
    range?: string;
    /** The other changes it makes, each as `line:column-line:column=text`. */
    additionalTextEdits?: string[];
}

/** The command that asks for completions again. */
const AGAIN = 'editor.action.triggerSuggest';

/** An item that runs no command. */
function plain(label: string, insertText = label): Shown {
    return { label, insertText };
}

/** An item that asks for completions again once inserted. */
function again(label: string, insertText = label): Shown {
    return { label, insertText, command: AGAIN };
}

function rangeText(range: vscode.Range): string {
    return `${range.start.line}:${range.start.character}-${range.end.line}:${range.end.character}`;
}

function replacedRange(item: vscode.CompletionItem): vscode.Range | undefined {
    return item.range && 'replacing' in item.range ? item.range.replacing : item.range;
}

function labelOf(item: vscode.CompletionItem): string {
    return typeof item.label === 'string'
        ? item.label
        : `${item.label.label} (${item.label.description})`;
}

function insertTextOf(item: vscode.CompletionItem): string {
    const text = item.insertText ?? labelOf(item);
    return typeof text === 'string' ? text : text.value;
}

function shown(item: vscode.CompletionItem): Shown {
    const result: Shown = { label: labelOf(item), insertText: insertTextOf(item) };
    if (item.command) {
        result.command = item.command.command;
    }
    const range = replacedRange(item);
    if (range) {
        result.range = rangeText(range);
    }
    if (item.additionalTextEdits?.length) {
        result.additionalTextEdits = item.additionalTextEdits.map(
            (edit) => `${rangeText(edit.range)}=${edit.newText}`
        );
    }
    return result;
}

function byLabel(a: Shown, b: Shown): number {
    const key = (shown: Shown) => `${shown.label}\u0000${shown.insertText}`;
    return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
}

/** A completion provider as `registerProviders` registers it. */
interface Registered {
    provider: vscode.CompletionItemProvider;
    triggerCharacters: string[];
}

/** The completion providers that `registerProviders` registers, caught instead of registered. */
function registeredCompletionProviders(): Registered[] {
    const caught: Registered[] = [];
    const none = { dispose: () => undefined };
    const sandbox = sinon.createSandbox();
    sandbox
        .stub(vscode.languages, 'registerCompletionItemProvider')
        .callsFake((_selector, provider, ...triggerCharacters) => {
            caught.push({ provider, triggerCharacters });
            return none;
        });
    // The other providers and listeners, which these tests do not ask.
    sandbox.stub(vscode.languages, 'registerHoverProvider').returns(none);
    sandbox.stub(vscode.languages, 'registerDefinitionProvider').returns(none);
    sandbox.stub(vscode.languages, 'registerCodeActionsProvider').returns(none);
    sandbox.stub(vscode.languages, 'setTextDocumentLanguage');
    sandbox.stub(vscode.workspace, 'onDidChangeTextDocument').returns(none);
    sandbox.stub(vscode.window, 'onDidChangeTextEditorSelection').returns(none);
    sandbox.stub(vscode.window, 'onDidChangeActiveTextEditor').returns(none);
    try {
        registerProviders();
    } finally {
        sandbox.restore();
    }
    return caught;
}

let providers: Registered[] = [];

/** Where a request is made. */
interface Place {
    /** The character typed last; else the user asked for completions. */
    trigger?: string;
    /** The folder of the file below `MythicMobs/`: `Mobs/` if not given. */
    folder?: string;
}

/**
 * The items at the end of the document, from every provider that VS Code asks: on a trigger
 * character, those registered with it; else all of them.
 */
async function itemsAtEnd(
    document: vscode.TextDocument,
    trigger?: string
): Promise<vscode.CompletionItem[]> {
    const items: vscode.CompletionItem[] = [];
    for (const { provider, triggerCharacters } of providers) {
        if (trigger && !triggerCharacters.includes(trigger)) {
            continue;
        }
        const answer = await provider.provideCompletionItems(
            document,
            // Not an offset: the file may have Windows line ends.
            document.lineAt(document.lineCount - 1).range.end,
            new vscode.CancellationTokenSource().token,
            {
                triggerKind: trigger
                    ? vscode.CompletionTriggerKind.TriggerCharacter
                    : vscode.CompletionTriggerKind.Invoke,
                triggerCharacter: trigger,
            }
        );
        if (answer) {
            items.push(...(Array.isArray(answer) ? answer : answer.items));
        }
    }
    return items;
}

/** What the user is offered at the end of the text, sorted by label. */
async function offered(content: string, place: Place = {}): Promise<Shown[]> {
    const document = await newFile(content, place.folder);
    return (await itemsAtEnd(document, place.trigger)).map(shown).sort(byLabel);
}

async function assertOffered(content: string, place: Place, expected: Shown[]): Promise<void> {
    assert.deepStrictEqual(await offered(content, place), [...expected].sort(byLabel));
}

/** Waits a little for a change that a provider makes to the document and does not wait for. */
async function settled(document: vscode.TextDocument): Promise<void> {
    const version = document.version;
    for (let tries = 0; tries < 40 && document.version === version; tries++) {
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
}

/**
 * The last row of a document with the text, shown in the editor, once the user asks for
 * completions at its end and accepts the item of the label. The item replaces its range, or
 * else inserts at the cursor; its other changes are made with it.
 */
async function rowAfterAccepting(content: string, label: string): Promise<string> {
    const document = await newFile(content);
    const editor = await vscode.window.showTextDocument(document);
    try {
        const end = document.lineAt(document.lineCount - 1).range.end;
        editor.selection = new vscode.Selection(end, end);
        const items = await itemsAtEnd(document);
        await settled(document);
        const item = items.find((found) => labelOf(found) === label);
        assert.ok(item, `no item ${label}`);
        const cursor = editor.selection.active;
        const edit = new vscode.WorkspaceEdit();
        for (const other of item.additionalTextEdits ?? []) {
            edit.replace(document.uri, other.range, other.newText);
        }
        edit.replace(
            document.uri,
            replacedRange(item) ?? new vscode.Range(cursor, cursor),
            insertTextOf(item).replaceAll('$0', '')
        );
        await vscode.workspace.applyEdit(edit);
        return document.lineAt(document.lineCount - 1).text;
    } finally {
        await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    }
}

function object(
    name: string,
    attributes: { name: string[]; enum?: string }[] = [],
    implementsTypes?: string[]
): Mechanic {
    return {
        plugin: 'PinnedCompletions',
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

/** An option of each type that a Schema can have, and a list of each Object type. */
const mobSchema: SchemaDataset = {
    Flag: { type: 'boolean', description: '' },
    Name: { type: 'string', description: '' },
    Mode: { type: 'enum', values: ['FAST', 'SLOW'], description: '' },
    Health: { type: 'integer', description: '' },
    Speed: { type: 'float', description: '' },
    Offset: { type: 'vector', description: '' },
    Tint: { type: 'rgb', description: '' },
    Color: { type: 'enum', enum: 'pinnedcolor', description: '' },
    Colors: { type: 'csv', of: 'pinnedcolor', description: '' },
    Tags: { type: 'list', of: 'pinnedcolor', description: '' },
    Options: {
        type: 'section',
        description: '',
        keys: {
            Inner: { type: 'string', description: '' },
            Deep: { type: 'section', description: '', keys: {} },
        },
    },
    Variables: { type: 'map', description: '' },
    Entry: {
        type: 'tuple',
        description: '',
        parts: [
            { type: 'enum', enum: 'pinnedcolor', description: '' },
            { type: 'boolean', description: '' },
        ],
    },
    Drops: {
        type: 'sections',
        description: '',
        keys: {
            Item: { type: 'string', description: '' },
            Amount: { type: 'integer', description: '' },
        },
    },
    Skills: { type: 'list', of: 'mechanic', triggers: ['pinnedtrigger'], description: '' },
    Conditions: { type: 'list', of: 'condition', description: '' },
    AIGoalSelectors: { type: 'list', of: 'aigoal', description: '' },
    AITargetSelectors: { type: 'list', of: 'aitarget', description: '' },
    ConsumeEffects: { type: 'list', of: 'consumeeffect', description: '' },
};

const metaskillSchema: SchemaDataset = {
    Skills: { type: 'list', of: 'mechanic', description: '' },
    Conditions: { type: 'list', of: 'condition', description: '' },
    Cooldown: { type: 'integer', description: '' },
};

const metaskillFile = URI.file('/srv/MythicMobs/Skills/pinned-metaskills.yml').toString();

const MECHANICS = [
    again('damage', 'damage{$0}'),
    again('message', 'message{$0}'),
    again('skill', 'skill{$0}'),
];
const CONDITIONS = [again('incombat', 'incombat{$0}'), again('onground', 'onground{$0}')];
const COLORS = [plain('BLUE'), plain('RED')];
const BOOLEANS = [plain('false'), plain('true')];

/** Under a Node of a mob file, with the cursor at the end. */
const mob = (rows: string) => `Pinned:\n${rows}`;
/** In the list of mechanics of a mob. */
const skills = (row: string) => mob(`  Skills:\n  - ${row}`);
/** In the list of conditions of a mob. */
const conditions = (row: string) => mob(`  Conditions:\n  - ${row}`);
const SKILLS_FOLDER = { folder: 'Skills/' };

suite('Pinned completions', () => {
    let host: vscode.TextDocument;
    suiteSetup(async () => {
        setSettings(extensionSettings);
        providers = registeredCompletionProviders();
        // Completions indent by the editor in use: one of this suite's, not of another test file.
        host = await newFile('');
        await vscode.window.showTextDocument(host);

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

        ScribeMechanicHandler.replaceRegistries();
        const registry = ScribeMechanicHandler.registry;
        registry.mechanic.addMechanic(
            object('damage', [
                { name: ['amount', 'a'] },
                { name: ['type', 't'], enum: 'pinnedcolor' },
            ]),
            object('skill', [
                { name: ['skill', 's'] },
                { name: ['conditions'], enum: 'conditions' },
            ]),
            object('message', [{ name: ['message', 'm'] }])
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

        nodeStore.replaceDocument(
            metaskillFile,
            getNodeFileType(metaskillFile)!,
            'Fireball:\n  Skills:\n  - damage{a=1}\nIcebolt:\n  Skills:\n  - damage{a=2}\n'
        );
        await initializePlaceholders({
            'caster.name': { aliases: [], description: '', returnType: 'STRING' },
        });
        await initializeMetaKeywords([
            { keyword: 'uppercase', originType: 'STRING', returnType: 'STRING', returnValue: '' },
            { keyword: 'abs', originType: 'INTEGER', returnType: 'INTEGER', returnValue: '' },
        ]);
    });
    suiteTeardown(async () => {
        nodeStore.forgetDocument(metaskillFile);
        setConditionActions({});
        ScribeMechanicHandler.replaceRegistries();
        setSchemaDatasets([]);
        getScribeEnumHandler().emptyDatasets();
        await vscode.window.showTextDocument(host);
        await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    });

    // genericFileCompletionProvider
    suite('Options of a Schema', () => {
        const OPTIONS = [
            again('AIGoalSelectors', 'AIGoalSelectors:\n- $0'),
            again('AITargetSelectors', 'AITargetSelectors:\n- $0'),
            again('Color', 'Color: $0'),
            again('Colors', 'Colors: $0'),
            again('Conditions', 'Conditions:\n- $0'),
            again('ConsumeEffects', 'ConsumeEffects:\n- $0'),
            again('Drops', 'Drops:\n- $0'),
            again('Entry', 'Entry: $0'),
            again('Flag', 'Flag: ${1|true,false|}$0'),
            again('Health', 'Health: $0'),
            again('Mode', 'Mode: $0'),
            again('Name', 'Name: $0'),
            again('Offset', 'Offset: $0'),
            again('Options', 'Options:\n  $0'),
            again('Skills', 'Skills:\n- $0'),
            again('Speed', 'Speed: $0'),
            again('Tags', 'Tags:\n- $0'),
            again('Tint', 'Tint: $0'),
            again('Variables', 'Variables:\n  $1: $2$0'),
        ];

        test('on a new row of a Node, each option of its Schema', async () => {
            await assertOffered(mob('  '), {}, OPTIONS);
            await assertOffered(mob('  '), { trigger: '\n' }, OPTIONS);
        });

        test('on a new row at the start, each option, indented to the Node', async () => {
            await assertOffered(
                mob(''),
                {},
                OPTIONS.map(({ label, insertText, command }) => ({
                    label,
                    insertText: `  ${insertText.replaceAll('\n', '\n  ')}`,
                    command,
                }))
            );
        });

        test('in a metaskill file, the options of its Schema', async () => {
            await assertOffered('Fireball:\n  ', SKILLS_FOLDER, [
                again('Conditions', 'Conditions:\n- $0'),
                again('Cooldown', 'Cooldown: $0'),
                again('Skills', 'Skills:\n- $0'),
            ]);
        });

        test('below the key of a list, a dash', async () => {
            await assertOffered(mob('  Skills:\n  '), {}, [again('-', '- $0')]);
            await assertOffered(mob('  Skills:\n    '), {}, [again('-', '- $0')]);
        });

        test('below a section, its options', async () => {
            await assertOffered(mob('  Options:\n    '), {}, [
                again('Deep', 'Deep:\n  $0'),
                again('Inner', 'Inner: $0'),
            ]);
        });

        test('below a section with no options, nothing', async () => {
            await assertOffered(mob('  Options:\n    Deep:\n      '), {}, []);
        });

        test('below a map, a new key', async () => {
            await assertOffered(mob('  Variables:\n    '), {}, [again('New Key', '$1: $2')]);
        });

        test('below a list of sections, a dash, and after it the options of a section', async () => {
            await assertOffered(mob('  Drops:\n  '), {}, [again('-', '- $0')]);
            await assertOffered(mob('  Drops:\n  - '), {}, [
                again('Amount', 'Amount: $0'),
                again('Item', 'Item: $0'),
            ]);
        });

        test('in a file with no file type, or in a comment, nothing', async () => {
            await assertOffered(mob('  '), { folder: '' }, []);
            await assertOffered(mob('  # Flag: '), {}, []);
        });

        test('after a boolean', async () => {
            await assertOffered(mob('  Flag: '), {}, BOOLEANS);
        });

        test('after a typed space, nothing', async () => {
            await assertOffered(mob('  Flag: '), { trigger: ' ' }, []);
        });

        test('after an option with listed values, the values', async () => {
            await assertOffered(mob('  Mode: '), {}, [plain('FAST'), plain('SLOW')]);
        });

        for (const key of ['Name', 'Health', 'Speed', 'Offset', 'Tint', 'Options', 'Variables']) {
            test(`after ${key}, nothing`, async () => {
                await assertOffered(mob(`  ${key}: `), {}, []);
            });
        }

        test('after an Enum, its values', async () => {
            await assertOffered(mob('  Color: '), {}, COLORS);
        });

        test('in a csv, the values not written yet', async () => {
            await assertOffered(mob('  Colors: RED,'), {}, [plain('BLUE')]);
        });

        test('in a list of an Enum, its values, after a space that it adds if missing', async () => {
            await assertOffered(mob('  Tags:\n  - '), {}, COLORS);
            await assertOffered(mob('  Tags:\n  -'), {}, [
                plain('BLUE', ' BLUE'),
                plain('RED', ' RED'),
            ]);
        });

        test('in a tuple, the values of each part', async () => {
            await assertOffered(mob('  Entry: '), {}, [
                again('BLUE', 'BLUE '),
                again('RED', 'RED '),
            ]);
            await assertOffered(mob('  Entry: RED '), {}, BOOLEANS);
        });
    });

    // mechanicCompletionProvider, for each Object type
    suite('Objects of a line', () => {
        test('after the dash of a mechanic list, the mechanics', async () => {
            await assertOffered(skills(''), { trigger: ' ' }, MECHANICS);
            await assertOffered(skills(''), {}, MECHANICS);
            await assertOffered(
                'Fireball:\n  Skills:\n  - ',
                { trigger: ' ', ...SKILLS_FOLDER },
                MECHANICS
            );
        });

        test('on typing the dash, nothing', async () => {
            await assertOffered(mob('  Skills:\n  -'), { trigger: '-' }, []);
        });

        test('asked right after the dash, the mechanic goes after a space', async () => {
            assert.strictEqual(
                await rowAfterAccepting(mob('  Skills:\n  -'), 'damage'),
                '  - damage{}'
            );
        });

        test('in a comment, nothing', async () => {
            await assertOffered(mob('  Skills:\n  # - '), { trigger: ' ' }, []);
        });

        test('in the list of an inline metaskill, the mechanics', async () => {
            await assertOffered(skills('skill{s=[\n    - '), { trigger: ' ' }, MECHANICS);
        });

        test('in a list of conditions in a value, the conditions', async () => {
            await assertOffered(skills('skill{conditions=[\n    - '), { trigger: ' ' }, CONDITIONS);
        });

        test('after the dash of each other Object type, its objects', async () => {
            await assertOffered(mob('  AIGoalSelectors:\n  - '), { trigger: ' ' }, [
                again('meleeattack', 'meleeattack{$0}'),
            ]);
            await assertOffered(mob('  AITargetSelectors:\n  - '), { trigger: ' ' }, [
                again('attacker', 'attacker{$0}'),
            ]);
            await assertOffered(mob('  ConsumeEffects:\n  - '), { trigger: ' ' }, [
                again('heal', 'heal{$0}'),
            ]);
        });
    });

    // conditionCompletionProvider
    suite('Conditions', () => {
        test('after the dash, the conditions and a bracket', async () => {
            const expected = [again('(', '( $0 )'), ...CONDITIONS];
            await assertOffered(conditions(''), { trigger: ' ' }, expected);
            await assertOffered(conditions(''), {}, expected);
        });

        test('after a condition, the actions and the operators', async () => {
            await assertOffered(conditions('incombat '), { trigger: ' ' }, [
                again('&&', '&& $0'),
                again('cast', 'cast $0'),
                again('true', 'true $0'),
                again('||', '|| $0'),
            ]);
        });

        test('after an action, the operators', async () => {
            await assertOffered(conditions('incombat true '), { trigger: ' ' }, [
                again('&&', '&& $0'),
                again('||', '|| $0'),
            ]);
        });

        test('after an action that takes a metaskill, the metaskills', async () => {
            await assertOffered(conditions('incombat cast '), { trigger: ' ' }, [
                again('Fireball', 'Fireball $0'),
                again('Icebolt', 'Icebolt $0'),
            ]);
        });

        test('in an open bracket, both brackets and the conditions', async () => {
            await assertOffered(conditions('( '), { trigger: ' ' }, [
                again('(', '( $0 )'),
                again(')', ') $0'),
                ...CONDITIONS,
            ]);
        });

        test('on typing the bracket, or in a comment, nothing', async () => {
            await assertOffered(conditions('('), { trigger: '(' }, []);
            await assertOffered(mob('  Conditions:\n  # - '), { trigger: ' ' }, []);
        });
    });

    // mechaniclineCompletionProvider
    suite('After the mechanic of a line', () => {
        test('a condition, a targeter and a trigger', async () => {
            await assertOffered(skills('damage{amount=1} '), { trigger: ' ' }, [
                again('?'),
                again('@'),
                again('~'),
            ]);
            await assertOffered(skills('damage '), { trigger: ' ' }, [
                again('?'),
                again('@'),
                again('~'),
            ]);
        });

        test('in a metaskill file, no trigger', async () => {
            await assertOffered(
                'Fireball:\n  Skills:\n  - damage{amount=1} ',
                { trigger: ' ', ...SKILLS_FOLDER },
                [again('?'), again('@')]
            );
        });

        test('after a targeter, no other targeter', async () => {
            await assertOffered(skills('damage @self '), { trigger: ' ' }, [
                again('?'),
                again('~'),
            ]);
        });

        test('after an inline condition, only another condition', async () => {
            await assertOffered(skills('damage ?incombat '), { trigger: ' ' }, [again('?')]);
        });

        test('inside the braces, nothing', async () => {
            await assertOffered(skills('damage{a=1; '), { trigger: ' ' }, []);
        });
    });

    // targeterCompletionProvider
    suite('Targeters', () => {
        test('after `@`, the targeters', async () => {
            await assertOffered(skills('damage @'), { trigger: '@' }, [
                again('Self', 'Self{$0}'),
                again('Target', 'Target{$0}'),
            ]);
        });

        test('in a list of conditions, nothing', async () => {
            await assertOffered(conditions('incombat @'), { trigger: '@' }, []);
        });
    });

    // triggerfileCompletionProvider
    suite('Triggers', () => {
        const TRIGGERS = [again('onAttack', 'onAttack $0')];

        test('after `~`, the triggers of the types that the key runs on', async () => {
            await assertOffered(skills('damage ~'), { trigger: '~' }, TRIGGERS);
            await assertOffered(skills('damage ~'), {}, TRIGGERS);
        });

        test('in a list of conditions, or in a metaskill file, nothing', async () => {
            await assertOffered(conditions('incombat ~'), { trigger: '~' }, []);
            await assertOffered(
                'Fireball:\n  Skills:\n  - damage ~',
                { trigger: '~', ...SKILLS_FOLDER },
                []
            );
        });
    });

    // inlineConditionCompletionProvider
    suite('Inline conditions', () => {
        test('after `?`, the conditions and what can follow it', async () => {
            await assertOffered(skills('damage ?'), { trigger: '?' }, [
                again('!'),
                again('~'),
                again('~!'),
                ...CONDITIONS,
            ]);
        });

        test('after `?~`, the conditions and `!`, and the triggers too', async () => {
            await assertOffered(skills('damage ?~'), { trigger: '~' }, [
                again('!'),
                ...CONDITIONS,
                again('onAttack', 'onAttack $0'),
            ]);
        });

        test('after `?!`, the conditions', async () => {
            await assertOffered(skills('damage ?!'), { trigger: '!' }, CONDITIONS);
        });

        test('in a list of conditions, nothing', async () => {
            await assertOffered(conditions('incombat ?'), { trigger: '?' }, []);
        });
    });

    // inlineMetaskillCompletionProvider and metaskillCompletionProvider
    suite('Metaskills', () => {
        test('after `=[`, an inline metaskill', async () => {
            await assertOffered(skills('skill{s=['), { trigger: '[' }, [
                again('Inline Metaskill', '\n  - $0\n  '),
            ]);
        });

        test('after `=[` in a list of conditions, nothing', async () => {
            await assertOffered(conditions('skill{s=['), { trigger: '[' }, []);
        });

        test('after `skill:`, the metaskills', async () => {
            await assertOffered(skills('skill:'), { trigger: ':' }, [
                again('Fireball', 'Fireball{$0}'),
                again('Icebolt', 'Icebolt{$0}'),
            ]);
        });

        test('after another mechanic and `:`, nothing', async () => {
            await assertOffered(skills('damage:'), { trigger: ':' }, []);
        });
    });

    // attributeCompletionProvider
    suite('Attributes', () => {
        const ATTRIBUTES = [plain('amount, a', 'amount='), again('type, t', 'type=')];

        test('after the brace, the attributes of the mechanic', async () => {
            await assertOffered(skills('damage{'), { trigger: '{' }, ATTRIBUTES);
        });

        test('after `;`, the attributes of the mechanic', async () => {
            await assertOffered(skills('damage{amount=1;'), { trigger: ';' }, ATTRIBUTES);
            await assertOffered(skills('damage{amount=1;'), {}, ATTRIBUTES);
        });

        test('after a second `;`, nothing, and the second one goes', async () => {
            const document = await newFile(skills('damage{amount=1;;'));
            assert.deepStrictEqual(await itemsAtEnd(document, ';'), []);
            assert.strictEqual(document.lineAt(2).text, '  - damage{amount=1;');
        });

        test('with no key above, or an unknown mechanic, nothing', async () => {
            await assertOffered(mob('  - damage{'), { trigger: '{' }, []);
            await assertOffered(skills('nosuch{'), { trigger: '{' }, []);
        });

        const bySetting = {
            main: ATTRIBUTES,
            shorter: [plain('a, amount', 'a='), again('t, type', 't=')],
            longer: ATTRIBUTES,
        };
        for (const [setting, expected] of Object.entries(bySetting)) {
            test(`with attributeAliasUsedInCompletions ${setting}`, async () => {
                const get = sinon.stub(ConfigProvider.registry.generic, 'get');
                get.callThrough();
                get.withArgs('attributeAliasUsedInCompletions').returns(setting);
                try {
                    await assertOffered(skills('damage{'), { trigger: '{' }, expected);
                } finally {
                    get.restore();
                }
            });
        }
    });

    // attributeValueCompletionProvider
    suite('Attribute values', () => {
        test('after `=` or `,`, the values of the Enum of the attribute', async () => {
            await assertOffered(skills('damage{type='), { trigger: '=' }, COLORS);
            await assertOffered(skills('damage{type=RED,'), { trigger: ',' }, COLORS);
        });

        test('after an attribute with no Enum, nothing', async () => {
            await assertOffered(skills('damage{amount='), { trigger: '=' }, []);
        });
    });

    // placeholderCompletionProvider
    suite('Placeholders', () => {
        test('after `<`, the first segments', async () => {
            await assertOffered(skills('message{m=<'), { trigger: '<' }, [
                again('caster', 'caster.'),
                again('placeholder', 'placeholder.'),
            ]);
        });

        test('after a placeholder and `.`, its Meta keywords', async () => {
            await assertOffered(skills('message{m=<caster.name.'), {}, [
                again('uppercase', 'uppercase.'),
                plain('uppercase>'),
            ]);
        });

        test('in a comment, nothing', async () => {
            await assertOffered(mob('  # <'), { trigger: '<' }, []);
        });
    });

    // commentTagsCompletionProvider
    suite('Comment tags', () => {
        test('after `# @` in a metaskill file, the tags', async () => {
            await assertOffered('Fireball:\n# @', { trigger: '@', ...SKILLS_FOLDER }, [
                plain('author', 'author $0'),
                plain('extend', 'extend ${1|damage,skill,message|}'),
                plain('link', 'link $0'),
                plain('mechanic', 'mechanic $0'),
                plain(
                    'param',
                    'param {${1|Comma-Separated list of values,pinnedcolor|}} ${2:paramName} - ${3:description}'
                ),
                plain('plugin', 'plugin $0'),
            ]);
        });

        test('in a mob file, nothing', async () => {
            await assertOffered(mob('# @'), { trigger: '@' }, []);
        });
    });

    // lineCommentCompletionProvider
    suite('Line comment', () => {
        test('after the tag, the Checks', async () => {
            const check = (name: string) => ({ ...plain(name), range: '1:35-1:35' });
            await assertOffered(mob('  # mythicscribe-disable-next-line '), { trigger: ' ' }, [
                check('disabled-plugin-name'),
                check('duplicate-entry'),
                check('duplicate-template'),
                check('missing-node'),
                check('unknown-name'),
            ]);
        });

        test('in another comment, nothing', async () => {
            await assertOffered(mob('  # a comment '), { trigger: ' ' }, []);
        });
    });
});
