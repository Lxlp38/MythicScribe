import * as assert from 'assert';

import { getScribeEnumHandler } from '../../../src/core/datasets/ScribeEnum';
import { ScribeMechanicHandler } from '../../../src/core/datasets/ScribeMechanic';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import { setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { mobType, nodeFileType } from '../nodeFileType';
import { useShippedFileTypes } from '../shippedDatasets';

const uri = 'untitled:a.yml';
const skills = nodeFileType('metaskill');

// `# mythicscribe-disable-next-line`, read by the store from plain text.
suite('The line comment', () => {
    // A name is a kind of Node while the Datasets in use say so.
    suiteSetup(() => useShippedFileTypes());

    let store: NodeStore;

    suiteSetup(() => {
        getScribeEnumHandler().addLambdaEnum('mob', []);
        const registry = ScribeMechanicHandler.registry;
        registry.targeter.addMechanic({
            plugin: 'MythicMobs',
            class: 'Self',
            name: ['Self'],
            description: '',
            link: '',
            attributes: [],
        });
        registry.mechanic.addMechanic({
            plugin: 'MythicMobs',
            class: 'summon',
            name: ['summon'],
            description: '',
            link: '',
            attributes: [
                { name: ['mob'], description: '', default_value: '', type: 'enum', enum: 'mob' },
                { name: ['amount'], description: '', default_value: '' },
            ],
        });
    });
    suiteTeardown(() => {
        ScribeMechanicHandler.emptyDatasets();
        getScribeEnumHandler().emptyDatasets();
        setSettings(defaultSettings());
    });
    setup(() => {
        setSettings(defaultSettings({ checkLevel: () => 'warning' }));
        store = new NodeStore();
    });

    /** Each Finding of the text, as its Check and the name at its range. */
    function findings(text: string, fileType = skills): string[] {
        store.replaceDocument(uri, fileType, text);
        const rows = text.split('\n');
        return store
            .findingsOf(uri)
            .map(
                ({ check, range: { start, end } }) =>
                    `${check} ${rows[start.line].substring(start.character, end.character)}`
            );
    }

    test('it silences the named Check on the next row, and no other row', () => {
        const text = [
            'a:',
            '  Skills:',
            '  # mythicscribe-disable-next-line missing-node',
            '  - summon{mob=Zed} @Self',
            '  - summon{mob=Ann} @Self',
        ].join('\n');
        assert.deepStrictEqual(findings(text), ['missing-node Ann']);
    });

    test('it covers every row of a Mechanic line that spans several', () => {
        const text = [
            'a:',
            '  Skills:',
            '  # mythicscribe-disable-next-line missing-node',
            '  - summon{',
            '      amount=1;',
            '      mob=Zed',
            '    } @Self',
            '  - summon{',
            '      mob=Ann}',
        ].join('\n');
        assert.deepStrictEqual(findings(text), ['missing-node Ann']);
    });

    test('it covers the next row that is no comment row', () => {
        const text = [
            'a:',
            '  Skills:',
            '  # mythicscribe-disable-next-line missing-node',
            '  # - summon{mob=Old}',
            '  - summon{mob=Zed}',
        ].join('\n');
        assert.deepStrictEqual(findings(text), []);
    });

    test('it leaves the Checks it does not name', () => {
        const text = [
            'a:',
            '  Skills:',
            '  # mythicscribe-disable-next-line duplicate-template',
            '  - summon{mob=Zed}',
        ].join('\n');
        assert.deepStrictEqual(findings(text), ['missing-node Zed']);
    });

    test('it names Checks separated by commas or blanks', () => {
        const text = [
            'A:',
            '  Health: 1',
            'B:',
            '  # mythicscribe-disable-next-line duplicate-entry,missing-node   duplicate-template',
            '  Template: A, A, Zed',
            '  Mount: Ann',
        ].join('\n');
        assert.deepStrictEqual(findings(text, mobType), ['missing-node Ann']);
    });

    test('with no name it silences every Check', () => {
        const text = [
            'A:',
            '  Health: 1',
            'B:',
            '  #mythicscribe-disable-next-line',
            '  Template: A, A, Zed',
        ].join('\n');
        assert.deepStrictEqual(findings(text, mobType), []);
    });

    test('a name that is no Check is ignored', () => {
        const named = (names: string) =>
            findings(
                [
                    'a:',
                    '  Skills:',
                    `  # mythicscribe-disable-next-line ${names}`,
                    '  - summon{mob=Zed}',
                ].join('\n')
            );
        assert.deepStrictEqual(named('missing-nod, missing-node'), []);
        // With no name of a Check left, it silences nothing rather than everything.
        assert.deepStrictEqual(named('missing-nod'), ['missing-node Zed']);
    });

    test('a # after a value is no such comment', () => {
        const text = [
            'a:',
            '  Skills:',
            '  - summon{amount=1} # mythicscribe-disable-next-line',
            '  - summon{mob=Zed}',
        ].join('\n');
        assert.deepStrictEqual(findings(text), ['missing-node Zed']);
    });

    test('a Finding of a Link that no file defines is silenced, as the Links change', () => {
        const text = [
            'a:',
            '  Skills:',
            '  # mythicscribe-disable-next-line missing-node',
            '  - summon{mob=Zed}',
            '  - summon{mob=Ann}',
        ].join('\n');
        assert.deepStrictEqual(findings(text), ['missing-node Ann']);

        store.replaceDocument('untitled:b.yml', mobType, 'Ann:\n  Health: 1\n');
        store.forgetDocument('untitled:b.yml');
        assert.deepStrictEqual(
            store.findingsOf(uri).map(({ check }) => check),
            ['missing-node']
        );
    });

    test('a comment that silences nothing is no Finding', () => {
        const text = [
            'a:',
            '  Skills:',
            '  # mythicscribe-disable-next-line missing-node',
            '  - summon{amount=1}',
        ].join('\n');
        assert.deepStrictEqual(findings(text), []);
    });
});
