import * as assert from 'assert';
import { createRequire } from 'module';

import { URI } from 'vscode-uri';

import { getFileType } from '../../../src/core/fileType';
import {
    CoreSettings,
    getSettings,
    onSettingsChange,
    setSettings,
} from '../../../src/core/settings';
import { useShippedFileTypes } from '../shippedDatasets';

/** Settings that a test gives the core, and that it can say have changed. */
function givenSettings(fileRegex: Record<string, string | undefined>) {
    const listeners: (() => void)[] = [];
    const settings: CoreSettings = {
        datasetSource: () => 'Local',
        minecraftVersion: (versions) => versions[0],
        isPluginEnabled: () => true,
        fileRegex: (name) => fileRegex[name],
        alwaysEnabled: () => false,
        customDatasets: () => Promise.resolve([]),
        parsingGlobPattern: () => undefined,
        excludeGlobPattern: () => undefined,
        parallelParsingLimit: () => undefined,
        parseOnSave: () => undefined,
        parseOnModification: () => undefined,
        checkLevel: () => 'off',
        attributeAliasUsedInCompletions: () => undefined,
        onDidChange: (listener) => listeners.push(listener),
    };
    return { settings, changed: () => listeners.forEach((listener) => listener()) };
}

/**
 * The core's settings as the extension finds them at activation: those of a copy of the module
 * loaded again, which no test has set. The core's tests share one process, and the module of the
 * others is left as it was.
 */
function settingsBeforeAnySet(): CoreSettings {
    const load = createRequire(__filename);
    const file = load.resolve('../../../src/core/settings');
    const loaded = load.cache[file];
    delete load.cache[file];
    try {
        return (load(file) as { getSettings: typeof getSettings }).getSettings();
    } finally {
        load.cache[file] = loaded;
    }
}

suite('The settings of the core', () => {
    test('until the extension sets settings, the core reads none', () => {
        const settings = settingsBeforeAnySet();
        assert.strictEqual(settings.datasetSource(), undefined);
        assert.strictEqual(settings.minecraftVersion(['1.21', '1.20']), '1.21');
        assert.strictEqual(settings.isPluginEnabled('MythicCrucible'), true);
        assert.strictEqual(settings.fileRegex('MythicMobs'), undefined);
        assert.strictEqual(settings.alwaysEnabled(), undefined);
    });

    test('a listener hears that the settings are set, and that they changed', () => {
        let heard = 0;
        onSettingsChange(() => heard++);
        const given = givenSettings({});
        setSettings(given.settings);
        assert.strictEqual(heard, 1, 'set');
        given.changed();
        assert.strictEqual(heard, 2, 'changed');

        // Settings that the core no longer reads are not heard.
        setSettings(givenSettings({}).settings);
        given.changed();
        assert.strictEqual(heard, 3);
    });

    test('the file type of a document follows the settings, and their changes', () => {
        useShippedFileTypes();
        const patterns: Record<string, string | undefined> = {
            MythicMobs: '[\\\\/]MythicMobs[\\\\/]',
            Mob: '[\\\\/]randomspawns[\\\\/]',
        };
        const given = givenSettings(patterns);
        setSettings(given.settings);
        const uri = URI.file('/server/MythicMobs/randomspawns/spawns.yml').toString();
        assert.strictEqual(getFileType(uri)?.key, 'mob');

        // A file type that the settings lack has the data's pattern.
        patterns.Mob = undefined;
        given.changed();
        assert.strictEqual(getFileType(uri)?.key, 'randomspawn');
    });
});
