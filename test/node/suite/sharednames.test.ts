import * as assert from 'assert';

import * as vscode from 'vscode';
import { URI } from 'vscode-uri';

import { attributeCompletionProvider } from '../../../src/common/completions/component/attributeCompletionProvider';
import { hoverProvider } from '../../../src/common/cursorLocationActions/providers/hoverprovider';
import { addCustomMechanics } from '../../../src/common/datasets/customDatasets';
import { ScribeMechanicHandler } from '../../../src/common/datasets/ScribeMechanic';
import type { Mechanic } from '../../../src/common/datasets/types/Mechanic';
import { getNodeFileType } from '../../../src/common/fileType';
import { NodeStore } from '../../../src/common/mythicnodes/nodeStore';
import { extensionSettings } from '../../../src/common/providers/configProvider';
import { setSettings } from '../../../src/common/settings';
import { toVsCompletionItem } from '../../../src/common/utils/vscodeValues';
import {
    completionProviderOf,
    hoverProviderOf,
    mobSkillKeys,
    newFile,
    withKey,
} from '../editorProviders';
import { useShippedFileTypes } from '../../core/shippedDatasets';

// Plugins of these tests only, so that new data cannot change what they check.
const PLUGIN_A = 'SharedNamesA';
const PLUGIN_B = 'SharedNamesB';
/** Disabled in the settings for the suite. */
const PLUGIN_OFF = 'SharedNamesOff';

/** A built-in Mechanic of a plugin, with attributes of these names. */
function mechanic(plugin: string, names: string[], attributes: string[] = []): Mechanic {
    return {
        plugin,
        class: `${plugin}Mechanic`,
        name: names,
        description: `the ${names[0]} of ${plugin}`,
        link: '',
        attributes: attributes.map((name) => ({
            name: [name],
            description: '',
            default_value: '',
        })),
    };
}

const registry = () => ScribeMechanicHandler.registry.mechanic;

/** The completions of Mechanics, each as `<label>` or `<label> (<description of the label>)`. */
function offered(): string[] {
    return registry()
        .mechanicCompletions.map(toVsCompletionItem)
        .map(({ label }) =>
            typeof label === 'string' ? label : `${label.label} (${label.description})`
        );
}

/** The text of the hover at the `|` in the text of a mob file. */
async function hoverAt(textWithCursor: string): Promise<string> {
    const offset = textWithCursor.indexOf('|');
    const document = await newFile(
        textWithCursor.slice(0, offset) + textWithCursor.slice(offset + 1)
    );
    const hover = await hoverProviderOf(hoverProvider).provideHover(
        document,
        document.positionAt(offset),
        new vscode.CancellationTokenSource().token
    );
    return (hover?.contents ?? [])
        .map((content) => (content instanceof vscode.MarkdownString ? content.value : ''))
        .join('\n');
}

/** The labels of the attributes offered at the end of the text of a mob file. */
async function attributesAtEnd(content: string): Promise<string[]> {
    const document = await newFile(content);
    const items = await completionProviderOf(attributeCompletionProvider).provideCompletionItems(
        document,
        document.lineAt(document.lineCount - 1).range.end,
        new vscode.CancellationTokenSource().token,
        { triggerKind: vscode.CompletionTriggerKind.TriggerCharacter, triggerCharacter: '{' }
    );
    const list = Array.isArray(items) ? items : (items?.items ?? []);
    return list.map((item) => item.label.toString());
}

/** The warnings of a mob file with the text, read alone. */
function warningsOf(text: string): string[] {
    const uri = URI.file('/srv/MythicMobs/Mobs/sharednames.yml').toString();
    const store = new NodeStore();
    store.replaceAll([{ uri, fileType: getNodeFileType(uri)!, text }]);
    return store.warningsOf(uri).map(({ message }) => message);
}

suite('Shared names', () => {
    withKey(mobSkillKeys, 'Skills');
    let plugins: unknown;
    suiteSetup(async () => {
        useShippedFileTypes();
        setSettings(extensionSettings);
        const config = vscode.workspace.getConfiguration('MythicScribe');
        plugins = config.inspect('enabledPlugins')?.globalValue;
        await config.update(
            'enabledPlugins',
            { ...(plugins as object), [PLUGIN_OFF]: false },
            vscode.ConfigurationTarget.Global
        );
    });
    suiteTeardown(() =>
        vscode.workspace
            .getConfiguration('MythicScribe')
            .update('enabledPlugins', plugins, vscode.ConfigurationTarget.Global)
    );

    // Each Dataset file of a plugin is added on its own, as the loader adds them.
    setup(() => {
        ScribeMechanicHandler.replaceRegistries();
        registry().addMechanic(mechanic(PLUGIN_A, ['share', 'aname'], ['amount', 'power']));
        registry().addMechanic(mechanic(PLUGIN_B, ['Share', 'bname'], ['amount', 'radius']));
    });
    teardown(() => ScribeMechanicHandler.replaceRegistries());

    test('a Shared name is offered once, marked with both plugins, and the other names of both as usual', () => {
        assert.deepStrictEqual(offered().sort(), [
            'aname',
            'bname',
            `share (shared by ${PLUGIN_A} and ${PLUGIN_B})`,
        ]);
    });

    test('on a Shared name, hover shows both Mechanics, one after the other', async () => {
        const hover = await hoverAt('Zed:\n  Skills:\n  - sh|are{amount=1}');
        const first = hover.indexOf(`the share of ${PLUGIN_A}`);
        const second = hover.indexOf(`the Share of ${PLUGIN_B}`);
        assert.ok(first >= 0 && second > first, hover);
        assert.ok(hover.indexOf(`Plugin: ${PLUGIN_A}`) < hover.indexOf(`Plugin: ${PLUGIN_B}`));
    });

    test('on a Shared name, the attributes of both Mechanics are offered, and one of either is no warning', async () => {
        assert.deepStrictEqual((await attributesAtEnd('Zed:\n  Skills:\n  - share{')).sort(), [
            'amount',
            'power',
            'radius',
        ]);
        assert.match(
            await hoverAt('Zed:\n  Skills:\n  - share{power=1;rad|ius=2}'),
            /Attribute.*\n.*radius/
        );
        assert.deepStrictEqual(
            warningsOf('Zed:\n  Type: ZOMBIE\n  Skills:\n  - share{power=1;radius=2}'),
            []
        );
    });

    test('with one of the plugins disabled, the name belongs to the other alone', () => {
        ScribeMechanicHandler.replaceRegistries();
        registry().addMechanic(mechanic(PLUGIN_A, ['share'], ['power']));
        registry().addMechanic(mechanic(PLUGIN_OFF, ['share'], ['radius']));
        assert.deepStrictEqual(offered(), ['share']);
        assert.strictEqual(registry().getMechanicByName('share')?.plugin, PLUGIN_A);
    });

    test('a Custom dataset that uses the name makes it its own', () => {
        addCustomMechanics([
            {
                elementType: 'Mechanic',
                source: 'custom.json',
                mechanics: [mechanic('Custom', ['share'], ['custom'])],
            },
        ]);
        assert.deepStrictEqual(offered().sort(), ['aname', 'bname', 'share']);
        const custom = registry().mechanicCompletions.find(({ label }) => label === 'share');
        assert.strictEqual(custom?.detail, 'the share of Custom');
        assert.strictEqual(registry().getMechanicByName('share')?.plugin, 'Custom');
    });

    test('two Datasets of one plugin share no name: the later one has it', () => {
        registry().addMechanic(mechanic(PLUGIN_A, ['share'], ['later']));
        assert.deepStrictEqual(offered().sort(), [
            'aname',
            'bname',
            `share (shared by ${PLUGIN_A} and ${PLUGIN_B})`,
        ]);
        assert.deepStrictEqual(
            registry()
                .getMechanicByName('share')!
                .getAttributes()
                .map(({ name }) => name[0])
                .sort(),
            ['amount', 'later', 'radius']
        );
    });
});
