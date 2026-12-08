import * as assert from 'assert';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import {
    attributeCompletionNames,
    attributeCompletionProvider,
} from '../../../src/common/completions/component/attributeCompletionProvider';
import { mechaniclineCompletionProvider } from '../../../src/common/completions/component/mechaniclineCompletionProvider';
import { mechanicCompletionProvider } from '../../../src/common/completions/component/mechanicsCompletionProvider';
import { conditionCompletionProvider } from '../../../src/common/completions/component/conditionsCompletionProvider';
import { keyAliases } from '../../../src/common/objectInfos';
import { ScribeMechanicHandler } from '../../../src/common/datasets/ScribeMechanic';
import { ConfigProvider, extensionSettings } from '../../../src/common/providers/configProvider';
import { setSettings } from '../../../src/common/settings';
import { placeholderCompletionProvider } from '../../../src/common/completions/component/placeholderCompletion';
import {
    initializeMetaKeywords,
    initializePlaceholders,
} from '../../../src/common/datasets/ScribePlaceholder';
import { MetaKeyword } from '../../../src/common/datasets/types/Placeholder';
import { useShippedFileTypes } from '../../core/shippedDatasets';
import { completionProviderOf, mobSkillKeys, newFile, withKey } from '../editorProviders';

/** Adds an object to a registry, with attributes of these names. */
function addObject(
    registry: keyof typeof ScribeMechanicHandler.registry,
    name: string,
    attributes: { name: string[]; enum?: string }[] = []
) {
    return ScribeMechanicHandler.registry[registry].addMechanic({
        plugin: 'MythicMobs',
        class: name,
        name: [name],
        description: '',
        link: '',
        attributes: attributes.map((attribute) => ({
            description: '',
            default_value: '',
            ...attribute,
            ...(attribute.enum ? { type: 'enum' as const } : {}),
        })),
    });
}

function metaKeyword(keyword: string, originType: string, returnType: string): MetaKeyword {
    return { keyword, originType, returnType, returnValue: '' };
}

/** The labels a provider offers at the end of the text. */
async function labelsAtEnd(
    register: () => vscode.Disposable,
    content: string,
    triggerCharacter?: string,
    folder?: string
): Promise<string[] | undefined> {
    const items = await itemsAtEnd(register, content, triggerCharacter, folder);
    return items?.map((item) => item.label.toString());
}

/** The completions a provider offers at the end of the text. */
async function itemsAtEnd(
    register: () => vscode.Disposable,
    content: string,
    triggerCharacter?: string,
    folder?: string
): Promise<vscode.CompletionItem[] | undefined> {
    const document = await newFile(content, folder);
    const items = await completionProviderOf(register).provideCompletionItems(
        document,
        // Not an offset: the file may have Windows line ends.
        document.lineAt(document.lineCount - 1).range.end,
        new vscode.CancellationTokenSource().token,
        {
            triggerKind: triggerCharacter
                ? vscode.CompletionTriggerKind.TriggerCharacter
                : vscode.CompletionTriggerKind.Invoke,
            triggerCharacter,
        }
    );
    if (!items) {
        return undefined;
    }
    return Array.isArray(items) ? items : items.items;
}

suite('Component Completions', () => {
    suiteSetup(() => {
        useShippedFileTypes();
        setSettings(extensionSettings);
    });

    suite('Attribute names', () => {
        const names = ['radius', 'r', 'rad'];

        for (const setting of ['shorter', 'longer'] as const) {
            test(`with ${setting} aliases, an attribute with no names has none`, () => {
                assert.strictEqual(attributeCompletionNames([], setting), undefined);
            });
        }

        test('with shorter aliases, the shortest name comes first', () => {
            assert.deepStrictEqual(attributeCompletionNames(names, 'shorter'), {
                mainname: 'r',
                names: ['r', 'radius', 'rad'],
            });
        });

        test('with longer aliases, the longest name comes first', () => {
            assert.deepStrictEqual(attributeCompletionNames(names, 'longer'), {
                mainname: 'radius',
                names: ['radius', 'r', 'rad'],
            });
        });

        test('with main aliases or no setting, the names keep their order', () => {
            for (const setting of ['main', undefined] as const) {
                assert.deepStrictEqual(attributeCompletionNames(names, setting), {
                    mainname: 'radius',
                    names: ['radius', 'r', 'rad'],
                });
            }
        });
    });

    suite('Attributes', () => {
        withKey(mobSkillKeys, 'Skills');
        suiteSetup(async () => {
            ScribeMechanicHandler.emptyDatasets();
            await addObject('mechanic', 'damage', [{ name: ['amount', 'a'] }]);
            await addObject('mechanic', 'nameless', [{ name: [] }, { name: ['radius', 'r'] }]);
        });
        suiteTeardown(() => ScribeMechanicHandler.emptyDatasets());

        test('a mechanic with no key above it gives no suggestions', async () => {
            assert.ok(!(await labelsAtEnd(attributeCompletionProvider, '- damage{', '{')));
        });

        test('the attributes of the mechanic before the brace are offered', async () => {
            assert.deepStrictEqual(
                await labelsAtEnd(
                    attributeCompletionProvider,
                    'test:\n  Skills:\n  - damage{\n      amount=1;',
                    ';'
                ),
                ['amount, a']
            );
        });

        for (const setting of ['shorter', 'longer'] as const) {
            test(`with ${setting} aliases, an attribute with no names is left out`, async () => {
                const get = sinon.stub(ConfigProvider.registry.generic, 'get');
                get.callThrough();
                get.withArgs('attributeAliasUsedInCompletions').returns(setting);
                try {
                    assert.deepStrictEqual(
                        await labelsAtEnd(
                            attributeCompletionProvider,
                            'test:\n  Skills:\n  - nameless{',
                            '{'
                        ),
                        [setting === 'shorter' ? 'r, radius' : 'radius, r']
                    );
                } finally {
                    get.restore();
                }
            });
        }
    });

    suite('Mechanics', () => {
        withKey(mobSkillKeys, 'Skills');
        suiteSetup(async () => {
            ScribeMechanicHandler.emptyDatasets();
            await addObject('mechanic', 'skill', [{ name: ['conditions'], enum: 'conditions' }]);
            await addObject('condition', 'incombat');
        });
        suiteTeardown(() => ScribeMechanicHandler.emptyDatasets());

        test('in a list of conditions, conditions are offered', async () => {
            assert.deepStrictEqual(
                await labelsAtEnd(
                    () => mechanicCompletionProvider('mechanic'),
                    'test:\n  Skills:\n  - skill{conditions=[\n    - ',
                    ' '
                ),
                ['incombat']
            );
        });

        // A Mechanic's completion is made when the Datasets load, and converted for VS Code once.
        test('a second request gets the same completion objects for the Mechanics', async () => {
            const skillIn = async () => {
                const items = await itemsAtEnd(
                    () => mechanicCompletionProvider('mechanic'),
                    'test:\n  Skills:\n  - ',
                    ' '
                );
                return items?.find(({ label }) => label === 'skill');
            };
            const first = await skillIn();
            assert.ok(first);
            assert.strictEqual(await skillIn(), first);
        });
    });

    // `OnlySchema` is a key of mechanic lines in the Schema of mobs, `OnlyGlobal` in the
    // global list of `meta/keyaliases.json`, which counts only in a file with no type.
    suite('Which keys hold mechanic lines', () => {
        withKey(mobSkillKeys, 'OnlySchema');
        withKey(keyAliases.Skills, 'OnlyGlobal');
        withKey(keyAliases.Skills, 'Skills');
        withKey(keyAliases.Conditions, 'Conditions');
        suiteSetup(async () => {
            ScribeMechanicHandler.emptyDatasets();
            await addObject('mechanic', 'damage');
            await addObject('condition', 'incombat');
        });
        suiteTeardown(() => ScribeMechanicHandler.emptyDatasets());

        const mechanics = (key: string, folder?: string) =>
            labelsAtEnd(
                () => mechanicCompletionProvider('mechanic'),
                `test:\n  ${key}:\n  - `,
                ' ',
                folder
            );

        test('in a file with a type, a key only its Schema has gets mechanics', async () => {
            assert.deepStrictEqual(await mechanics('OnlySchema'), ['damage']);
        });

        test('in a file with a type, the global list does not count', async () => {
            assert.strictEqual(await mechanics('OnlyGlobal'), undefined);
        });

        test('in a file with no type, Skills still gets mechanics', async () => {
            assert.deepStrictEqual(await mechanics('Skills', ''), ['damage']);
        });

        test('in a file with no type, Conditions gets conditions', async () => {
            const labels = await labelsAtEnd(
                conditionCompletionProvider,
                'test:\n  Conditions:\n  - ',
                ' ',
                ''
            );
            assert.ok(labels?.includes('incombat'), String(labels));
        });

        test('in a file with no type, a key only a Schema has gets none', async () => {
            assert.strictEqual(await mechanics('OnlySchema', ''), undefined);
        });
    });

    suite('Mechanic line', () => {
        withKey(mobSkillKeys, 'Skills');

        test('after a condition, only another condition is offered', async () => {
            assert.deepStrictEqual(
                await labelsAtEnd(
                    mechaniclineCompletionProvider,
                    'test:\n  Skills:\n  - damage{amount=1} ?onGround '
                ),
                ['?']
            );
        });

        test('without a targeter or a trigger, both are offered', async () => {
            assert.deepStrictEqual(
                (
                    await labelsAtEnd(
                        mechaniclineCompletionProvider,
                        'test:\n  Skills:\n  - damage{amount=1} '
                    )
                )?.sort(),
                ['?', '@', '~']
            );
        });
    });

    suite('Placeholders', () => {
        suiteSetup(async () => {
            await initializePlaceholders({
                'caster.var.[VariableName]': { aliases: [], description: '', returnType: 'ALL' },
            });
            await initializeMetaKeywords([
                metaKeyword('indexof{value=[String]}', 'STRING', 'INTEGER'),
                metaKeyword('remove{value=text}', 'STRING', 'STRING'),
                metaKeyword('formatted', 'ALL', 'STRING'),
                metaKeyword('uppercase', 'STRING', 'STRING'),
                metaKeyword('abs', 'INTEGER', 'INTEGER'),
            ]);
        });

        test('after two Meta keywords with arguments, the Meta keywords of what the last returns complete', async () => {
            const labels = await labelsAtEnd(
                placeholderCompletionProvider,
                'test:\n  Skills:\n  - message{m=<caster.var.x.indexof{value=a}.formatted.remove{value=b}.',
                '.'
            );
            assert.ok(labels?.includes('uppercase'), labels?.join());
            assert.ok(!labels?.includes('abs'), labels?.join());
        });
    });
});
