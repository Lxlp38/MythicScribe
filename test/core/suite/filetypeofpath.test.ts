import * as assert from 'assert';

import packageJson from '../../../package.json';
import { FilePatterns, findFileType } from '../../../src/common/fileType';

// The rule runs on plain paths and patterns: no document, no settings.
suite('The file type of a path', () => {
    const defaults: Record<string, string> =
        packageJson.contributes.configuration.properties['MythicScribe.fileRegex'].default;
    const titles: Record<string, string> = {
        metaskill: 'Metaskill',
        mob: 'Mob',
        item: 'Item',
        stat: 'Stat',
        randomspawn: 'RandomSpawn',
    };
    const patterns: FilePatterns = {
        mythicMobs: defaults.MythicMobs,
        alwaysEnabled: false,
        types: Object.fromEntries(
            Object.entries(titles).map(([type, title]) => [type, defaults[title]])
        ),
    };

    function typeOf(path: string, more: Partial<FilePatterns> = {}): string | undefined {
        return findFileType(path, { ...patterns, ...more })?.type;
    }

    test('the default patterns on five paths', () => {
        assert.strictEqual(typeOf('/srv/MythicMobs/Skills/Mobs/x.yml'), 'metaskill');
        assert.strictEqual(typeOf('/home/Mobs/MythicMobs/Skills/a.yml'), 'metaskill');
        assert.strictEqual(typeOf('/srv/MythicMobs/packs/p/Skills/a.yml'), 'metaskill');
        assert.strictEqual(typeOf('/srv/MythicMobs/Files/Skills/boss.mob.yml'), 'mob');
        assert.strictEqual(typeOf('/srv/MythicMobs/Mobs/Files/a.skill.yml'), 'mob');
        assert.strictEqual(typeOf('C:\\srv\\MythicMobs\\Skills\\Mobs\\x.yml'), 'metaskill');
    });

    test('patterns that a user changed', () => {
        const types = { ...patterns.types, mob: 'monsters' };
        assert.strictEqual(typeOf('/srv/MythicMobs/Skills/monsters.yml', { types }), 'metaskill');
        assert.strictEqual(typeOf('/srv/MythicMobs/monsters/Skills/a.yml', { types }), 'mob');
        assert.strictEqual(typeOf('/srv/MythicMobs/Mobs/a.yml', { types }), undefined);
        const mythicMobs = '[\\\\/]plugins[\\\\/]Mythic[\\\\/]';
        assert.strictEqual(typeOf('/srv/plugins/Mythic/Mobs/a.yml', { mythicMobs }), 'mob');
        assert.strictEqual(typeOf('/srv/MythicMobs/Mobs/a.yml', { mythicMobs }), undefined);
    });

    test('the MythicMobs folder nearest the file counts', () => {
        assert.strictEqual(typeOf('/srv/MythicMobs/Mobs/old/MythicMobs/Skills/a.yml'), 'metaskill');
    });

    test('a file of MythicMobs with no type, and a file outside it', () => {
        assert.deepStrictEqual(findFileType('/srv/MythicMobs/a.yml', patterns), {
            type: undefined,
        });
        assert.strictEqual(findFileType('/srv/Mobs/a.yml', patterns), undefined);
    });

    test('with alwaysEnabled and no MythicMobs folder, the whole path counts', () => {
        const always = { ...patterns, alwaysEnabled: true };
        assert.strictEqual(findFileType('/srv/Mobs/Skills/a.yml', always)?.type, 'mob');
        assert.deepStrictEqual(findFileType('/srv/a.yml', always), { type: undefined });
        assert.strictEqual(
            findFileType('/srv/Mobs/MythicMobs/Skills/a.yml', always)?.type,
            'metaskill'
        );
    });
});
