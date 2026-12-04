import * as assert from 'assert';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import { attributeCompletionProvider } from '../../../src/common/completions/component/attributeCompletionProvider';
import { mechaniclineCompletionProvider } from '../../../src/common/completions/component/mechaniclineCompletionProvider';
import { mechanicCompletionProvider } from '../../../src/common/completions/component/mechanicsCompletionProvider';
import { keyAliases } from '../../../src/common/objectInfos';
import { ScribeMechanicHandler } from '../../../src/common/datasets/ScribeMechanic';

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

/** The provider that a function registers, caught instead of registered. */
function providerOf(register: () => vscode.Disposable): vscode.CompletionItemProvider {
    const stub = sinon
        .stub(vscode.languages, 'registerCompletionItemProvider')
        .returns({ dispose: () => undefined });
    try {
        register();
        return stub.firstCall.args[1];
    } finally {
        stub.restore();
    }
}

let files = 0;

/** A new document with the text, in the Mobs folder of MythicMobs. Not saved. */
async function mobFile(content: string): Promise<vscode.TextDocument> {
    files++;
    const path = `/srv/MythicMobs/Mobs/componentcompletions${files}.yml`;
    const document = await vscode.workspace.openTextDocument(
        vscode.Uri.from({ scheme: 'untitled', path })
    );
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, new vscode.Position(0, 0), content);
    await vscode.workspace.applyEdit(edit);
    return document;
}

/** The labels a provider offers at the end of the text. */
async function labelsAtEnd(
    register: () => vscode.Disposable,
    content: string,
    triggerCharacter?: string
): Promise<string[] | undefined> {
    const document = await mobFile(content);
    const items = await providerOf(register).provideCompletionItems(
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
    return (Array.isArray(items) ? items : items.items).map((item) => item.label.toString());
}

suite('Component Completions', () => {
    suite('Attributes', () => {
        suiteSetup(async () => {
            keyAliases.Skills.push('Skills');
            ScribeMechanicHandler.emptyDatasets();
            await addObject('mechanic', 'damage', [{ name: ['amount', 'a'] }]);
        });
        suiteTeardown(() => {
            keyAliases.Skills.splice(keyAliases.Skills.indexOf('Skills'), 1);
            ScribeMechanicHandler.emptyDatasets();
        });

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
    });

    suite('Mechanics', () => {
        suiteSetup(async () => {
            keyAliases.Skills.push('Skills');
            ScribeMechanicHandler.emptyDatasets();
            await addObject('mechanic', 'skill', [{ name: ['conditions'], enum: 'conditions' }]);
            await addObject('condition', 'incombat');
        });
        suiteTeardown(() => {
            keyAliases.Skills.splice(keyAliases.Skills.indexOf('Skills'), 1);
            ScribeMechanicHandler.emptyDatasets();
        });

        test('in a list of conditions, conditions are offered', async () => {
            assert.deepStrictEqual(
                await labelsAtEnd(
                    () => mechanicCompletionProvider('mechanic', () => keyAliases.Skills),
                    'test:\n  Skills:\n  - skill{conditions=[\n    - ',
                    ' '
                ),
                ['incombat']
            );
        });
    });

    suite('Mechanic line', () => {
        suiteSetup(() => keyAliases.Skills.push('Skills'));
        suiteTeardown(() => keyAliases.Skills.splice(keyAliases.Skills.indexOf('Skills'), 1));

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
});
