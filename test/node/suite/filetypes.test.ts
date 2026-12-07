import * as assert from 'assert';

import fileTypes from '../../../data-v2/meta/filetypes.json';
import { type FileType, getFileRegex } from '../../../src/common/fileTypes';

suite('File types', () => {
    /** The types whose regex a path matches. */
    function typesOf(path: string): string[] {
        return Object.entries<FileType>(fileTypes)
            .filter(([, type]) => new RegExp(getFileRegex(type)).test(path))
            .map(([name]) => name);
    }

    test('a file in the folder of a type', () => {
        assert.deepStrictEqual(typesOf('/MythicMobs/Mobs/boss.yml'), ['mob']);
        assert.deepStrictEqual(typesOf('/MythicMobs/packs/x/droptables/a.yml'), ['droptable']);
        assert.deepStrictEqual(typesOf('C:\\MythicMobs\\RandomSpawns\\a.yml'), ['randomspawn']);
    });

    test('the one file of a type', () => {
        assert.deepStrictEqual(typesOf('/MythicMobs/stats.yml'), ['stat']);
        assert.deepStrictEqual(typesOf('/MythicMobs/config/config-mobs.yml'), ['config-mobs']);
        assert.deepStrictEqual(typesOf('C:\\MythicMobs\\config\\config-rpg.yml'), ['config-rpg']);
        assert.deepStrictEqual(typesOf('/MythicMobs/mystats.yml'), []);
        assert.deepStrictEqual(typesOf('/MythicMobs/stats.yml.bak'), []);
    });

    test('a file that says its type in its name', () => {
        assert.deepStrictEqual(typesOf('/MythicMobs/Files/boss.mob.yml'), ['mob']);
        assert.deepStrictEqual(typesOf('/MythicMobs/files/boss.Mob.yml'), ['mob']);
        assert.deepStrictEqual(typesOf('/MythicMobs/Files/boss.yml'), []);
        assert.deepStrictEqual(typesOf('/MythicMobs/boss.mob.yml'), []);
    });

    test('no two types share a name', () => {
        const titles = Object.values(fileTypes).map(({ title }) => title);
        assert.strictEqual(new Set(titles).size, titles.length);
    });
});
