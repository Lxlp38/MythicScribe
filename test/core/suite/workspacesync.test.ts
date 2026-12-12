import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { URI } from 'vscode-uri';

import { onDidPutInUse, readAndUseDatasets } from '../../../src/core/datasets/datasetLoader';
import { getFileType, setFileTypes } from '../../../src/core/fileType';
import type { DiskEvent } from '../../../src/core/mythicnodes/diskBatches';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import { WorkspaceSync } from '../../../src/core/mythicnodes/workspaceSync';
import { type CustomDataset, setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { MemoryWorkspace } from '../memoryWorkspace';
import { nodeDatasetHost } from '../nodeDatasetHost';
import {
    shippedFileTypes,
    shippedNodeFileTypeOfOtherPlugin,
    useShippedFileTypes,
} from '../shippedDatasets';

const mobs = 'file:///w/MythicMobs/Mobs';

/** A file of the Mobs folder. */
function mobFile(name: string): string {
    return `${mobs}/${name}`;
}

/** A file that defines one Mob. */
function mob(name: string): string {
    return `${name}:\n  Type: ZOMBIE\n`;
}

// The sync reads a workspace in memory: no VS Code, no disk.
suite('The sync of the store with the workspace', () => {
    let workspace: MemoryWorkspace;
    let store: NodeStore;
    let sync: WorkspaceSync;

    suiteSetup(() => {
        setSettings(defaultSettings());
        useShippedFileTypes();
    });

    teardown(() => setSettings(defaultSettings()));

    /** A sync of a new workspace and store, where paths ignore case or not. */
    function start(pathsIgnoreCase = false): void {
        workspace = new MemoryWorkspace();
        store = new NodeStore({ pathsIgnoreCase });
        sync = new WorkspaceSync(workspace, store, undefined, { pause: 0, longest: 0 });
    }

    setup(() => start());

    /** The names of the Mobs in the store. */
    function mobNames(): string[] {
        return store
            .nodesOf('mob')
            .map(({ name }) => name.text)
            .sort();
    }

    /** The Mobs in the store, as `<name> <URI>`. */
    function mobsAt(): string[] {
        return store
            .nodesOf('mob')
            .map(({ name, uri }) => `${name.text} ${uri}`)
            .sort();
    }

    suite('The scan', () => {
        test('reads an open document with unsaved changes from the editor, and a closed file with a BOM from the disk', async () => {
            workspace.save(mobFile('open.yml'), mob('SavedMob'));
            workspace.open(mobFile('open.yml'), mob('UnsavedMob'));
            workspace.save(mobFile('closed.yml'), `\uFEFF${mob('ClosedMob')}`);

            assert.strictEqual(await sync.scan(), true);

            assert.deepStrictEqual(mobNames(), ['ClosedMob', 'UnsavedMob']);
        });

        test('reads the text that an open document has once every file is read', async () => {
            workspace.save(mobFile('typing.yml'), mob('SavedMob'));
            workspace.open(mobFile('typing.yml'), mob('TypedMob'));
            workspace.save(mobFile('slow.yml'), mob('SlowMob'));
            workspace.whileReading(mobFile('slow.yml'), () =>
                workspace.open(mobFile('typing.yml'), mob('LaterMob'))
            );

            await sync.scan();

            assert.deepStrictEqual(mobNames(), ['LaterMob', 'SlowMob']);
        });

        test('reads from the editor a document opened and edited during the scan', async () => {
            workspace.save(mobFile('opened.yml'), mob('SavedMob'));
            workspace.save(mobFile('slow.yml'), mob('SlowMob'));
            workspace.whileReading(mobFile('slow.yml'), () =>
                workspace.open(mobFile('opened.yml'), mob('OpenedMob'))
            );

            await sync.scan();

            assert.deepStrictEqual(mobNames(), ['OpenedMob', 'SlowMob']);
        });

        test('reads from the disk a document closed without saving during the scan', async () => {
            workspace.save(mobFile('discarded.yml'), mob('SavedMob'));
            workspace.open(mobFile('discarded.yml'), mob('DiscardedMob'));
            workspace.save(mobFile('slow.yml'), mob('SlowMob'));
            workspace.whileReading(mobFile('slow.yml'), () =>
                workspace.close(mobFile('discarded.yml'))
            );

            await sync.scan();

            assert.deepStrictEqual(mobNames(), ['SavedMob', 'SlowMob']);
        });

        test('where paths ignore case, reads an open document whose path is cased otherwise, under its URI', async () => {
            start(true);
            workspace.save(mobFile('cased.yml'), mob('SavedMob'));
            workspace.open(mobFile('CASED.yml'), mob('UnsavedMob'));

            await sync.scan();

            assert.deepStrictEqual(mobsAt(), [`UnsavedMob ${mobFile('CASED.yml')}`]);
        });

        test('where paths keep their case, a document cased otherwise is another file', async () => {
            workspace.save(mobFile('cased.yml'), mob('SavedMob'));
            workspace.open(mobFile('CASED.yml'), mob('UnsavedMob'));

            await sync.scan();

            assert.deepStrictEqual(mobsAt(), [`SavedMob ${mobFile('cased.yml')}`]);
        });

        test('reads a closed file saved as UTF-16 with a BOM, as the editor does', async () => {
            const little = Buffer.from(`\uFEFF${mob('LittleMob')}`, 'utf16le');
            workspace.save(mobFile('utf16le.yml'), little);
            const big = Buffer.from(`\uFEFF${mob('BigMob')}`, 'utf16le').swap16();
            workspace.save(mobFile('utf16be.yml'), big);

            await sync.scan();

            assert.deepStrictEqual(mobNames(), ['BigMob', 'LittleMob']);
        });

        test('reads from the editor an open document whose file cannot be read, and leaves out a closed one', async () => {
            workspace.save(mobFile('unreadable.yml'), mob('SavedMob'));
            workspace.makeUnreadable(mobFile('unreadable.yml'));
            workspace.open(mobFile('unreadable.yml'), mob('UnsavedMob'));
            workspace.save(mobFile('closed.yml'), mob('ClosedMob'));
            workspace.makeUnreadable(mobFile('closed.yml'));

            await sync.scan();

            assert.deepStrictEqual(mobNames(), ['UnsavedMob']);
        });

        test('reads a closed file whose rows end with a lone carriage return, as the editor does', async () => {
            workspace.save(
                mobFile('oldmac.yml'),
                'FirstMob:\r  Type: ZOMBIE\rSecondMob:\r  Type: SKELETON\r'
            );

            await sync.scan();

            const nodes = store
                .nodesOf('mob')
                .map(({ name }) => [name.text, name.range.start.line]);
            assert.deepStrictEqual(nodes, [
                ['FirstMob', 0],
                ['SecondMob', 2],
            ]);
        });

        test('does not read a file whose type cannot be told, and ends', async () => {
            const settings = defaultSettings();
            setSettings({
                ...settings,
                fileRegex: (name) => (name === 'Mob' ? '(' : settings.fileRegex(name)),
            });
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.save('file:///w/MythicMobs/Skills/s.yml', 'Skill:\n  Skills:\n  - delay 1\n');

            await sync.scan();

            assert.deepStrictEqual(mobNames(), []);
            assert.deepStrictEqual(workspace.steps, [
                ['find', 2],
                ['filter', 0],
                ['read', 0],
                ['store', 0],
                ['total', 0],
            ]);
        });

        test('reports each step, with the files found, of Nodes, read and stored, then the Nodes', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob') + mob('BMob'));
            workspace.save(mobFile('b.yml'), mob('CMob'));
            workspace.save(mobFile('notes.txt'), 'not found');
            workspace.save('file:///w/elsewhere.yml', 'Not: a file of Nodes\n');

            await sync.scan();

            assert.deepStrictEqual(workspace.steps, [
                ['find', 3],
                ['filter', 2],
                ['read', 2],
                ['store', 2],
                ['total', 3],
            ]);
        });

        test('reads only the files of the patterns of the settings', async () => {
            setSettings(
                defaultSettings({
                    parsingGlobPattern: () => '**/*.yml',
                    excludeGlobPattern: () => '**/old/**',
                })
            );
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.save(mobFile('b.yaml'), mob('BMob'));
            workspace.save(mobFile('old/c.yml'), mob('CMob'));

            await sync.scan();

            assert.deepStrictEqual(mobNames(), ['AMob']);
        });

        test('a file whose file type goes while it is read is not stored under the old one', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.save(mobFile('slow.yml'), mob('SlowMob'));
            workspace.whileReading(mobFile('slow.yml'), noMobFolder);

            await sync.scan();

            assert.deepStrictEqual(mobNames(), []);
        });

        test('reads the files of patterns relative to the workspace folder, with no leading **/', async () => {
            setSettings(
                defaultSettings({
                    parsingGlobPattern: () => 'MythicMobs/Mobs/**/*.yml',
                    excludeGlobPattern: () => 'MythicMobs/Mobs/old/**',
                })
            );
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.save(mobFile('Bosses/b.yml'), mob('BMob'));
            workspace.save(mobFile('old/c.yml'), mob('CMob'));

            await sync.scan();

            assert.deepStrictEqual(mobNames(), ['AMob', 'BMob']);
        });

        test('a parallelParsingLimit that is no integer is rounded down, for the scan and the files created', async () => {
            setSettings(defaultSettings({ parallelParsingLimit: () => 1.5 }));
            workspace.save(mobFile('a.yml'), mob('AMob'));
            await sync.scan();
            workspace.save(mobFile('b.yml'), mob('BMob'));

            await sync.filesCreated([mobFile('b.yml')]);

            assert.deepStrictEqual(mobNames(), ['AMob', 'BMob']);
        });

        test('with a parallelParsingLimit of 0, forgets everything and reads nothing', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            await sync.scan();
            setSettings(defaultSettings({ parallelParsingLimit: () => 0 }));

            assert.strictEqual(await sync.scan(), true);

            assert.deepStrictEqual(mobNames(), []);
        });
    });
    /** Settings where no folder holds Mobs, as a new set of Datasets may make them. */
    function noMobFolder(): void {
        const settings = defaultSettings();
        setSettings({
            ...settings,
            fileRegex: (name) => (name === 'Mob' ? 'NoSuchFolder' : settings.fileRegex(name)),
        });
    }

    suite('Files created, deleted and renamed', () => {
        test('a created file is read from its bytes, with the BOM rules', async () => {
            const bytes = Buffer.from(`\uFEFF${mob('NewMob')}`, 'utf16le');
            workspace.save(mobFile('new.yml'), bytes);
            workspace.save(mobFile('mac.yml'), 'MacMob:\r  Type: ZOMBIE\r');

            assert.strictEqual(
                await sync.filesCreated([mobFile('new.yml'), mobFile('mac.yml')]),
                true
            );

            assert.deepStrictEqual(mobNames(), ['MacMob', 'NewMob']);
        });

        test('a created file whose file type goes while it is read is not stored under the old one', async () => {
            workspace.save(mobFile('slow.yml'), mob('SlowMob'));
            workspace.whileReading(mobFile('slow.yml'), noMobFolder);

            assert.strictEqual(await sync.filesCreated([mobFile('slow.yml')]), false);

            assert.deepStrictEqual(mobNames(), []);
        });

        test('a created file that is open is read from the editor', async () => {
            workspace.save(mobFile('new.yml'), mob('SavedMob'));
            workspace.open(mobFile('new.yml'), mob('TypedMob'));

            await sync.filesCreated([mobFile('new.yml')]);

            assert.deepStrictEqual(mobNames(), ['TypedMob']);
        });

        test('a created file that is no file of Nodes changes nothing', async () => {
            workspace.save('file:///w/notes.yml', mob('NotAMob'));

            assert.strictEqual(await sync.filesCreated(['file:///w/notes.yml']), false);

            assert.deepStrictEqual(mobNames(), []);
        });

        test('a created folder is read: the files of the patterns under it (B3)', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.save(mobFile('Bosses/boss.yml'), mob('BossMob'));
            workspace.save(mobFile('Bosses/notes.txt'), mob('NotesMob'));

            assert.strictEqual(await sync.filesCreated([mobs]), true);

            assert.deepStrictEqual(mobNames(), ['AMob', 'BossMob']);
        });

        test('a created folder under one of Nodes is read (B3)', async () => {
            workspace.save(mobFile('Bosses/boss.yml'), mob('BossMob'));

            await sync.filesCreated([mobFile('Bosses')]);

            assert.deepStrictEqual(mobNames(), ['BossMob']);
        });

        test('a created folder is read with patterns relative to the workspace folder, not to it', async () => {
            setSettings(
                defaultSettings({
                    parsingGlobPattern: () => 'MythicMobs/Mobs/**/*.yml',
                    excludeGlobPattern: () => 'MythicMobs/Mobs/Bosses/old/**',
                })
            );
            workspace.save(mobFile('Bosses/boss.yml'), mob('BossMob'));
            workspace.save(mobFile('Bosses/Deep/deep.yml'), mob('DeepMob'));
            workspace.save(mobFile('Bosses/old/old.yml'), mob('OldMob'));
            workspace.save(mobFile('outside.yml'), mob('OutsideMob'));

            assert.strictEqual(await sync.filesCreated([mobFile('Bosses')]), true);

            assert.deepStrictEqual(mobNames(), ['BossMob', 'DeepMob']);
        });

        test('a deleted file is forgotten', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.save(mobFile('b.yml'), mob('BMob'));
            await sync.scan();
            workspace.delete(mobFile('a.yml'));

            assert.strictEqual(sync.filesDeleted([mobFile('a.yml')]), true);

            assert.deepStrictEqual(mobNames(), ['BMob']);
        });

        test('a deleted folder forgets every document under it (B2)', async () => {
            workspace.save(mobFile('Bosses/a.yml'), mob('AMob'));
            workspace.save(mobFile('Bosses/Deep/b.yml'), mob('BMob'));
            workspace.save(mobFile('Bossesque.yml'), mob('NextDoorMob'));
            await sync.scan();
            workspace.delete(mobFile('Bosses'));

            assert.strictEqual(sync.filesDeleted([mobFile('Bosses')]), true);

            assert.deepStrictEqual(mobNames(), ['NextDoorMob']);
        });

        test('a renamed file is forgotten at its old path and read from its bytes at its new one', async () => {
            workspace.save(mobFile('old.yml'), mob('OldMob'));
            await sync.scan();
            workspace.move(mobFile('old.yml'), mobFile('new.yml'));

            assert.strictEqual(
                await sync.filesRenamed([
                    { oldUri: mobFile('old.yml'), newUri: mobFile('new.yml') },
                ]),
                true
            );

            assert.deepStrictEqual(mobsAt(), [`OldMob ${mobFile('new.yml')}`]);
        });

        test('a file renamed with a UTF-16 BOM is read as the editor reads it', async () => {
            workspace.save(mobFile('old.txt'), Buffer.from(`\uFEFF${mob('WideMob')}`, 'utf16le'));
            workspace.move(mobFile('old.txt'), mobFile('wide.yml'));

            await sync.filesRenamed([{ oldUri: mobFile('old.txt'), newUri: mobFile('wide.yml') }]);

            assert.deepStrictEqual(mobNames(), ['WideMob']);
        });

        test('a renamed folder moves its documents (B2)', async () => {
            workspace.save(mobFile('Bosses/a.yml'), mob('AMob'));
            workspace.save(mobFile('Bosses/Deep/b.yml'), mob('BMob'));
            await sync.scan();
            workspace.move(mobFile('Bosses'), mobFile('Elites'));

            await sync.filesRenamed([{ oldUri: mobFile('Bosses'), newUri: mobFile('Elites') }]);

            assert.deepStrictEqual(mobsAt(), [
                `AMob ${mobFile('Elites/a.yml')}`,
                `BMob ${mobFile('Elites/Deep/b.yml')}`,
            ]);
        });

        test('a renamed folder whose search fails leaves the other renames of the batch to be read', async () => {
            workspace.save(mobFile('Bosses/a.yml'), mob('AMob'));
            workspace.save(mobFile('Minions/b.yml'), mob('BMob'));
            await sync.scan();
            workspace.move(mobFile('Bosses'), mobFile('Elites'));
            workspace.move(mobFile('Minions'), mobFile('Grunts'));
            workspace.makeUnsearchable(mobFile('Grunts'));

            assert.strictEqual(
                await sync.filesRenamed([
                    { oldUri: mobFile('Bosses'), newUri: mobFile('Elites') },
                    { oldUri: mobFile('Minions'), newUri: mobFile('Grunts') },
                ]),
                true
            );

            assert.deepStrictEqual(mobsAt(), [`AMob ${mobFile('Elites/a.yml')}`]);
        });

        test('where paths ignore case, a rename that only changes case leaves one document (B4)', async () => {
            start(true);
            workspace.save(mobFile('cased.yml'), mob('SavedMob'));
            workspace.open(mobFile('CASED.yml'), mob('OpenMob'));
            await sync.scan();
            // The editor renames the open document with its file.
            workspace.move(mobFile('cased.yml'), mobFile('Cased.yml'));
            workspace.close(mobFile('CASED.yml'));
            workspace.open(mobFile('Cased.yml'), mob('OpenMob'));

            await sync.filesRenamed([
                { oldUri: mobFile('cased.yml'), newUri: mobFile('Cased.yml') },
            ]);

            assert.deepStrictEqual(mobsAt(), [`OpenMob ${mobFile('Cased.yml')}`]);
        });

        test('where paths ignore case, a deleted file cased otherwise is forgotten (B4)', async () => {
            start(true);
            workspace.save(mobFile('cased.yml'), mob('SavedMob'));
            workspace.open(mobFile('CASED.yml'), mob('OpenMob'));
            await sync.scan();
            workspace.close(mobFile('CASED.yml'));
            workspace.delete(mobFile('cased.yml'));

            sync.filesDeleted([mobFile('cased.yml')]);

            assert.deepStrictEqual(mobNames(), []);
        });
    });

    suite('Files changed on disk by another program', () => {
        /**
         * Tells the sync of paths that changed on disk, as the watcher does, and waits for the
         * batch. It gives how many times the marks are drawn for it.
         */
        async function changed(what: DiskEvent, ...uris: string[]): Promise<number> {
            const answers = await Promise.all(uris.map((uri) => sync.changedOnDisk(what, uri)));
            return answers.filter((marksChanged) => marksChanged).length;
        }

        test('a closed file changed is read again, and one deleted is forgotten, with no search', async () => {
            workspace.save(mobFile('a.yml'), mob('OldMob'));
            workspace.save(mobFile('b.yml'), mob('BMob'));
            await sync.scan();
            const { searches } = workspace.diskUse;
            workspace.save(mobFile('a.yml'), mob('NewMob'));

            assert.strictEqual(await changed('changed', mobFile('a.yml')), 1);
            assert.deepStrictEqual(mobNames(), ['BMob', 'NewMob']);

            workspace.delete(mobFile('b.yml'));
            assert.strictEqual(await changed('deleted', mobFile('b.yml')), 1);
            assert.deepStrictEqual(mobNames(), ['NewMob']);
            assert.strictEqual(workspace.diskUse.searches, searches);
        });

        test('with no scan, as parseOnStartup off leaves it, a change reads nothing', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));

            assert.strictEqual(await changed('created', mobFile('a.yml')), 0);

            assert.deepStrictEqual(mobNames(), []);
            assert.deepStrictEqual(workspace.diskUse, { searches: 0, reads: 0, types: 0 });
        });

        test('with a parallelParsingLimit below 1, a change reads nothing', async () => {
            setSettings(defaultSettings({ parallelParsingLimit: () => 0 }));
            await sync.scan();
            workspace.save(mobFile('a.yml'), mob('AMob'));

            assert.strictEqual(await changed('created', mobFile('a.yml')), 0);

            assert.deepStrictEqual(mobNames(), []);
        });

        test('a document open with unsaved changes keeps its text, whatever becomes of its file', async () => {
            workspace.save(mobFile('open.yml'), mob('OldMob'));
            workspace.open(mobFile('open.yml'), mob('UnsavedMob'));
            workspace.save(mobFile('Bosses/boss.yml'), mob('BossMob'));
            workspace.open(mobFile('Bosses/boss.yml'), mob('UnsavedBoss'));
            await sync.scan();
            workspace.save(mobFile('open.yml'), mob('DiskMob'));

            assert.strictEqual(await changed('changed', mobFile('open.yml')), 0);
            assert.deepStrictEqual(mobNames(), ['UnsavedBoss', 'UnsavedMob']);

            workspace.delete(mobFile('open.yml'));
            workspace.delete(mobFile('Bosses'));
            assert.strictEqual(await changed('deleted', mobFile('open.yml'), mobFile('Bosses')), 0);
            assert.deepStrictEqual(mobNames(), ['UnsavedBoss', 'UnsavedMob']);
        });

        test('a save in the editor, which the watcher hears too, still follows parseOnSave', async () => {
            setSettings(
                defaultSettings({ parseOnSave: () => false, parseOnModification: () => false })
            );
            workspace.save(mobFile('a.yml'), mob('OldMob'));
            workspace.open(mobFile('a.yml'), mob('OldMob'));
            await sync.scan();
            workspace.open(mobFile('a.yml'), mob('SavedMob'));
            workspace.save(mobFile('a.yml'), mob('SavedMob'));

            sync.documentSaved(mobFile('a.yml'), () => mob('SavedMob'));
            assert.strictEqual(await changed('changed', mobFile('a.yml')), 0);

            assert.deepStrictEqual(mobNames(), ['OldMob']);
        });

        test('a document whose file was deleted while it was open is forgotten once it closes', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.open(mobFile('a.yml'), mob('AMob'));
            workspace.save(mobFile('Bosses/b.yml'), mob('BMob'));
            workspace.open(mobFile('Bosses/b.yml'), mob('BMob'));
            await sync.scan();
            workspace.delete(mobFile('a.yml'));
            workspace.delete(mobFile('Bosses'));
            await changed('deleted', mobFile('a.yml'), mobFile('Bosses'));

            // VS Code says that a document closes when only its language changes: it stays open.
            await sync.documentClosed(mobFile('a.yml'));
            assert.deepStrictEqual(mobNames(), ['AMob', 'BMob']);

            workspace.close(mobFile('a.yml'));
            workspace.close(mobFile('Bosses/b.yml'));
            const drawn = await Promise.all([
                sync.documentClosed(mobFile('a.yml')),
                sync.documentClosed(mobFile('Bosses/b.yml')),
            ]);
            assert.deepStrictEqual(drawn, [true, false]);
            assert.deepStrictEqual(mobNames(), []);
        });

        test('a document whose file came back while it was open keeps its Nodes once it closes', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.open(mobFile('a.yml'), mob('AMob'));
            await sync.scan();
            workspace.delete(mobFile('a.yml'));
            await changed('deleted', mobFile('a.yml'));
            workspace.save(mobFile('a.yml'), mob('AMob'));
            await changed('created', mobFile('a.yml'));
            workspace.close(mobFile('a.yml'));
            const { types } = workspace.diskUse;

            assert.strictEqual(await sync.documentClosed(mobFile('a.yml')), false);

            assert.deepStrictEqual(mobNames(), ['AMob']);
            assert.strictEqual(workspace.diskUse.types, types);
        });

        test('a batch of files is read with one search, and the marks are drawn once', async () => {
            workspace.save(mobFile('kept.yml'), mob('OldMob'));
            workspace.save(mobFile('gone.yml'), mob('GoneMob'));
            await sync.scan();
            const { searches } = workspace.diskUse;
            workspace.save(mobFile('kept.yml'), mob('KeptMob'));
            workspace.delete(mobFile('gone.yml'));
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.save(mobFile('b.yml'), mob('BMob'));

            const drawn = await Promise.all([
                sync.changedOnDisk('changed', mobFile('kept.yml')),
                sync.changedOnDisk('deleted', mobFile('gone.yml')),
                sync.changedOnDisk('created', mobFile('a.yml')),
                sync.changedOnDisk('created', mobFile('b.yml')),
            ]);

            assert.deepStrictEqual(drawn, [true, false, false, false]);
            assert.deepStrictEqual(mobNames(), ['AMob', 'BMob', 'KeptMob']);
            assert.strictEqual(workspace.diskUse.searches, searches + 1);
        });

        test('a file deleted and created again in one batch is one change', async () => {
            workspace.save(mobFile('a.yml'), mob('OldMob'));
            await sync.scan();
            const { reads } = workspace.diskUse;
            workspace.save(mobFile('a.yml'), mob('NewMob'));

            const drawn = await Promise.all([
                sync.changedOnDisk('deleted', mobFile('a.yml')),
                sync.changedOnDisk('created', mobFile('a.yml')),
            ]);

            assert.deepStrictEqual(drawn, [true, false]);
            assert.deepStrictEqual(mobNames(), ['NewMob']);
            assert.strictEqual(workspace.diskUse.reads, reads + 1);
        });

        test('a file that the patterns leave out is not read', async () => {
            setSettings(defaultSettings({ excludeGlobPattern: () => '**/old/**' }));
            await sync.scan();
            workspace.save(mobFile('old/a.yml'), mob('OldMob'));
            workspace.save(mobFile('notes.txt'), mob('NotesMob'));

            assert.strictEqual(
                await changed('created', mobFile('old/a.yml'), mobFile('notes.txt')),
                0
            );
            assert.deepStrictEqual(mobNames(), []);
        });

        test('a file that is no file of Nodes has nothing searched or read', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            await sync.scan();
            const { searches, reads, types } = workspace.diskUse;
            workspace.save('file:///w/logs/latest.log', 'a row');

            assert.strictEqual(await changed('changed', 'file:///w/logs/latest.log'), 0);
            assert.deepStrictEqual(workspace.diskUse, { searches, reads, types });

            assert.strictEqual(await changed('created', 'file:///w/logs/latest.log'), 0);
            // Looked at, as it could be a folder that holds files of Nodes.
            assert.deepStrictEqual(workspace.diskUse, { searches, reads, types: types + 1 });

            workspace.delete('file:///w/logs/latest.log');
            assert.strictEqual(await changed('deleted', 'file:///w/logs/latest.log'), 0);
            assert.deepStrictEqual(workspace.diskUse, { searches, reads, types: types + 1 });
        });

        test('in a workspace with no file of Nodes, the folders created are neither looked at nor searched', async () => {
            workspace.save('file:///w/package.json', '{}');
            await sync.scan();
            const diskUse = { ...workspace.diskUse };
            workspace.save('file:///w/node_modules/yaml/ci.yml', 'on: push\n');

            await changed(
                'created',
                'file:///w/node_modules',
                'file:///w/node_modules/yaml',
                'file:///w/node_modules/yaml/ci.yml'
            );

            assert.deepStrictEqual(workspace.diskUse, diskUse);
        });

        test('in a workspace with no file of Nodes, a MythicMobs folder created is read', async () => {
            await sync.scan();
            workspace.save(mobFile('a.yml'), mob('AMob'));

            await changed('created', 'file:///w/MythicMobs');

            assert.deepStrictEqual(mobNames(), ['AMob']);
        });

        test('a path that cannot be looked at keeps its Nodes, and is looked at again with the next batch', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            workspace.save(mobFile('Bosses/b.yml'), mob('BMob'));
            await sync.scan();
            workspace.delete(mobFile('a.yml'));
            workspace.delete(mobFile('Bosses'));
            workspace.makeUnreachable(mobFile('a.yml'));
            workspace.makeUnreachable(mobFile('Bosses'));

            assert.strictEqual(await changed('deleted', mobFile('a.yml'), mobFile('Bosses')), 0);
            assert.deepStrictEqual(mobNames(), ['AMob', 'BMob']);

            workspace.makeUnreachable(mobFile('a.yml'), false);
            workspace.makeUnreachable(mobFile('Bosses'), false);
            workspace.save(mobFile('c.yml'), mob('CMob'));
            await changed('created', mobFile('c.yml'));
            assert.deepStrictEqual(mobNames(), ['CMob']);
        });

        suite('Without parseOnModification, an open document', () => {
            /** Opens a file scanned as `OldMob`, then writes it on disk with the settings given. */
            async function openThenWrite(
                onDisk: string,
                inEditor: string,
                parseOnSave: boolean
            ): Promise<number> {
                workspace.save(mobFile('a.yml'), mob('OldMob'));
                workspace.open(mobFile('a.yml'), mob('OldMob'));
                await sync.scan();
                setSettings(
                    defaultSettings({
                        parseOnModification: () => false,
                        parseOnSave: () => parseOnSave,
                    })
                );
                workspace.save(mobFile('a.yml'), mob(onDisk));
                // VS Code takes the disk's text into a document with no unsaved changes.
                workspace.open(mobFile('a.yml'), mob(inEditor));
                return changed('changed', mobFile('a.yml'));
            }

            test('that has the new text of its file is read', async () => {
                assert.strictEqual(await openThenWrite('NewMob', 'NewMob', true), 1);
                assert.deepStrictEqual(mobNames(), ['NewMob']);
            });

            test('with unsaved changes is left alone', async () => {
                assert.strictEqual(await openThenWrite('NewMob', 'TypedMob', true), 0);
                assert.deepStrictEqual(mobNames(), ['OldMob']);
            });

            test('is left alone without parseOnSave', async () => {
                assert.strictEqual(await openThenWrite('NewMob', 'NewMob', false), 0);
                assert.deepStrictEqual(mobNames(), ['OldMob']);
            });
        });

        test('a folder moved in, told as one path, has its files read, and one moved out its files forgotten', async () => {
            workspace.save(mobFile('Bosses/a.yml'), mob('AMob'));
            workspace.save(mobFile('Bosses/Deep/b.yml'), mob('BMob'));
            workspace.save(mobFile('Bosses/notes.txt'), mob('NotesMob'));
            workspace.save('file:///w/Other/MythicMobs/Mobs/c.yml', mob('CMob'));
            await sync.scan();
            workspace.move('file:///w/MythicMobs', 'file:///w/Server/MythicMobs');

            await changed('deleted', 'file:///w/MythicMobs');
            assert.deepStrictEqual(mobNames(), ['CMob']);

            await changed('created', 'file:///w/Server');
            assert.deepStrictEqual(mobsAt().slice(0, 2), [
                'AMob file:///w/Server/MythicMobs/Mobs/Bosses/a.yml',
                'BMob file:///w/Server/MythicMobs/Mobs/Bosses/Deep/b.yml',
            ]);
        });

        test('a folder deleted and created again with other files holds those alone', async () => {
            workspace.save(mobFile('Bosses/a.yml'), mob('AMob'));
            workspace.save(mobFile('Bosses/b.yml'), mob('OldMob'));
            workspace.save(mobFile('Bosses/open.yml'), mob('OpenMob'));
            workspace.open(mobFile('Bosses/open.yml'), mob('OpenMob'));
            await sync.scan();
            workspace.delete(mobFile('Bosses'));
            workspace.save(mobFile('Bosses/b.yml'), mob('NewMob'));
            workspace.save(mobFile('Bosses/c.yml'), mob('CMob'));

            await changed('created', mobFile('Bosses'));
            assert.deepStrictEqual(mobNames(), ['CMob', 'NewMob', 'OpenMob']);

            workspace.close(mobFile('Bosses/open.yml'));
            await sync.documentClosed(mobFile('Bosses/open.yml'));
            assert.deepStrictEqual(mobNames(), ['CMob', 'NewMob']);
        });

        test('a file created and opened at once is read from the editor', async () => {
            await sync.scan();
            workspace.save(mobFile('new.yml'), mob('SavedMob'));
            workspace.open(mobFile('new.yml'), mob('TypedMob'));

            assert.strictEqual(await changed('created', mobFile('new.yml')), 1);

            assert.deepStrictEqual(mobNames(), ['TypedMob']);
        });

        test('files whose search fails are read with the next batch', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            await sync.scan();
            workspace.save(mobFile('b.yml'), mob('BMob'));
            workspace.delete(mobFile('a.yml'));
            workspace.failNextSearch();

            await changed('created', mobFile('b.yml'), mobFile('a.yml'));
            assert.deepStrictEqual(mobNames(), []);

            workspace.save(mobFile('c.yml'), mob('CMob'));
            await changed('created', mobFile('c.yml'));
            assert.deepStrictEqual(mobNames(), ['BMob', 'CMob']);
        });

        test('a file changed that cannot be read keeps the Nodes it had', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            await sync.scan();
            workspace.makeUnreadable(mobFile('a.yml'));

            assert.strictEqual(await changed('changed', mobFile('a.yml')), 0);
            assert.deepStrictEqual(mobNames(), ['AMob']);
        });

        test('where paths ignore case, a file renamed in case alone is one document, under its new URI', async () => {
            start(true);
            workspace.save(mobFile('Cased.yml'), mob('CasedMob'));
            await sync.scan();
            workspace.move(mobFile('Cased.yml'), mobFile('cased.yml'));

            await Promise.all([
                sync.changedOnDisk('created', mobFile('cased.yml')),
                sync.changedOnDisk('deleted', mobFile('Cased.yml')),
            ]);

            assert.deepStrictEqual(mobsAt(), [`CasedMob ${mobFile('cased.yml')}`]);
        });

        test('a file with the text that the store has changes nothing', async () => {
            workspace.save(mobFile('a.yml'), mob('AMob'));
            await sync.scan();

            assert.strictEqual(await changed('changed', mobFile('a.yml')), 0);
            assert.deepStrictEqual(mobNames(), ['AMob']);
        });

        /** Time enough for a batch to be read before the work that started first, if it could. */
        function timeToOvertake(): Promise<void> {
            return new Promise((resolve) => setTimeout(resolve, 20));
        }

        /**
         * Runs `during` while the file is read for the first time, whose bytes are already taken:
         * the read gives the text that the file had before it.
         */
        function afterBytesOf(uri: string, during: () => Promise<void>): void {
            let first = true;
            workspace.afterReading(uri, async () => {
                if (first) {
                    first = false;
                    await during();
                }
            });
        }

        test('a file that changes again while its batch is read ends with its newest text', async () => {
            workspace.save(mobFile('a.yml'), mob('OldMob'));
            await sync.scan();
            let second: Promise<number> | undefined;
            afterBytesOf(mobFile('a.yml'), async () => {
                workspace.save(mobFile('a.yml'), mob('NewestMob'));
                second = changed('changed', mobFile('a.yml'));
                await timeToOvertake();
            });
            workspace.save(mobFile('a.yml'), mob('NewMob'));

            await changed('changed', mobFile('a.yml'));
            await second;

            assert.deepStrictEqual(mobNames(), ['NewestMob']);
        });

        test('a file that changes or goes while the scan reads it ends as the disk has it', async () => {
            workspace.save(mobFile('a.yml'), mob('OldMob'));
            workspace.save(mobFile('gone.yml'), mob('GoneMob'));
            let heard: Promise<unknown> | undefined;
            afterBytesOf(mobFile('a.yml'), async () => {
                workspace.save(mobFile('a.yml'), mob('NewMob'));
                workspace.delete(mobFile('gone.yml'));
                heard = Promise.all([
                    changed('changed', mobFile('a.yml')),
                    changed('deleted', mobFile('gone.yml')),
                ]);
                await timeToOvertake();
            });

            await sync.scan();
            await heard;

            assert.deepStrictEqual(mobNames(), ['NewMob']);
        });

        test('a file created in VS Code that changes while it is read ends with its newest text', async () => {
            await sync.scan();
            workspace.save(mobFile('a.yml'), mob('FirstMob'));
            let heard: Promise<number> | undefined;
            afterBytesOf(mobFile('a.yml'), async () => {
                workspace.save(mobFile('a.yml'), mob('NewMob'));
                heard = changed('created', mobFile('a.yml'));
                await timeToOvertake();
            });

            await sync.filesCreated([mobFile('a.yml')]);
            await heard;

            assert.deepStrictEqual(mobNames(), ['NewMob']);
        });

        for (const first of ['VS Code', 'the watcher']) {
            test(`what is done in VS Code is heard twice and ends the same, ${first} first`, async () => {
                setSettings(defaultSettings({ excludeGlobPattern: () => '**/old/**' }));
                workspace.save(mobFile('gone.yml'), mob('GoneMob'));
                workspace.save(mobFile('from.yml'), mob('MovedMob'));
                await sync.scan();
                workspace.save(mobFile('new.yml'), mob('NewMob'));
                workspace.save(mobFile('old/out.yml'), mob('LeftOutMob'));
                workspace.delete(mobFile('gone.yml'));
                workspace.move(mobFile('from.yml'), mobFile('to.yml'));
                const inVsCode = async () => {
                    await sync.filesCreated([mobFile('new.yml'), mobFile('old/out.yml')]);
                    sync.filesDeleted([mobFile('gone.yml')]);
                    await sync.filesRenamed([
                        { oldUri: mobFile('from.yml'), newUri: mobFile('to.yml') },
                    ]);
                };
                const byTheWatcher = async () => {
                    await Promise.all([
                        changed('created', mobFile('new.yml'), mobFile('old/out.yml')),
                        changed('deleted', mobFile('gone.yml'), mobFile('from.yml')),
                        changed('created', mobFile('to.yml')),
                    ]);
                };

                const [one, other] =
                    first === 'VS Code' ? [inVsCode, byTheWatcher] : [byTheWatcher, inVsCode];
                await one();
                await other();

                assert.deepStrictEqual(mobsAt(), [
                    `LeftOutMob ${mobFile('old/out.yml')}`,
                    `MovedMob ${mobFile('to.yml')}`,
                    `NewMob ${mobFile('new.yml')}`,
                ]);
            });
        }

        test('a document opened between the change of its file and the batch is read at once', async () => {
            workspace.save(mobFile('a.yml'), mob('OldMob'));
            await sync.scan();
            workspace.save(mobFile('a.yml'), mob('NewMob'));
            workspace.open(mobFile('a.yml'), mob('NewMob'));

            assert.strictEqual(
                sync.documentOpened(mobFile('a.yml'), () => mob('NewMob')),
                true
            );
            await changed('changed', mobFile('a.yml'));
            assert.deepStrictEqual(mobNames(), ['NewMob']);

            assert.strictEqual(
                sync.documentOpened(mobFile('a.yml'), () => mob('NewMob')),
                false
            );
        });

        test('a document opened that the store does not hold is not read, nor is any with no scan', async () => {
            sync.documentSaved(mobFile('a.yml'), () => mob('SavedMob'));
            assert.strictEqual(
                sync.documentOpened(mobFile('a.yml'), () => mob('OpenedMob')),
                false
            );
            await sync.scan();
            assert.strictEqual(
                sync.documentOpened(mobFile('b.yml'), () => mob('BMob')),
                false
            );
            assert.deepStrictEqual(mobNames(), []);
        });

        test('once disposed, a change reads nothing', async () => {
            await sync.scan();
            workspace.save(mobFile('a.yml'), mob('AMob'));
            sync.dispose();

            assert.strictEqual(await changed('created', mobFile('a.yml')), 0);
            assert.deepStrictEqual(mobNames(), []);
        });
    });

    suite('Documents saved and edited', () => {
        const edit = {
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
            text: 'x',
        };

        test('a saved document is read again from its text', async () => {
            workspace.save(mobFile('a.yml'), mob('OldMob'));
            await sync.scan();

            assert.strictEqual(
                sync.documentSaved(mobFile('a.yml'), () => mob('NewMob')),
                true
            );

            assert.deepStrictEqual(mobNames(), ['NewMob']);
        });

        test('without parseOnSave, a saved document is not read again', async () => {
            workspace.save(mobFile('a.yml'), mob('OldMob'));
            await sync.scan();
            setSettings(defaultSettings({ parseOnSave: () => false }));

            assert.strictEqual(
                sync.documentSaved(mobFile('a.yml'), () => mob('NewMob')),
                false
            );

            assert.deepStrictEqual(mobNames(), ['OldMob']);
        });

        test('an edited document is read again by default', async () => {
            workspace.save(mobFile('a.yml'), mob('OldMob'));
            await sync.scan();

            assert.strictEqual(
                sync.documentChanged(mobFile('a.yml'), () => mob('NewMob'), [edit]),
                true
            );

            assert.deepStrictEqual(mobNames(), ['NewMob']);
        });

        test('without parseOnModification, an edit only drops the marks it made wrong', async () => {
            const skills = 'file:///w/MythicMobs/Skills/s.yml';
            const text = 'Skill:\n  Skills:\n  - delay 10\n  - delay 10\n';
            workspace.save(skills, text);
            await sync.scan();
            setSettings(defaultSettings({ parseOnModification: () => false }));
            assert.strictEqual(store.marksOf(skills).length, 2);
            const typed = {
                range: { start: { line: 3, character: 4 }, end: { line: 3, character: 4 } },
                text: '1',
            };

            assert.strictEqual(
                sync.documentChanged(skills, () => text, [typed]),
                true
            );
            assert.strictEqual(
                sync.documentChanged(skills, () => text, [edit]),
                false
            );

            assert.strictEqual(store.marksOf(skills).length, 1);
            assert.deepStrictEqual(
                store.nodesOf('metaskill').map(({ name }) => name.text),
                ['Skill']
            );
        });
    });

    suite('Documents edited, and the Findings held', () => {
        const edit = {
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
            text: 'N',
        };
        /** What the sync asked of the Findings. */
        let asked: string[];

        setup(() => {
            asked = [];
            sync = new WorkspaceSync(workspace, store, {
                hold: () => asked.push('hold'),
                release: () => asked.push('release'),
            });
        });

        test('an edit holds the Findings, and a save shows them', () => {
            sync.documentChanged(mobFile('a.yml'), () => mob('A'), [edit]);
            assert.deepStrictEqual(asked, ['hold']);

            sync.documentSaved(mobFile('a.yml'), () => mob('A'));
            assert.deepStrictEqual(asked, ['hold', 'release']);
        });

        test('a save shows the Findings without parseOnSave too', () => {
            setSettings(defaultSettings({ parseOnSave: () => false }));
            sync.documentSaved(mobFile('a.yml'), () => mob('A'));
            assert.deepStrictEqual(asked, ['release']);
        });

        test('an edit of a document that is no file of Nodes changes no mark and holds nothing', () => {
            assert.strictEqual(
                sync.documentChanged('output:extension-output', () => mob('A'), [edit]),
                false
            );
            assert.deepStrictEqual(asked, []);
        });
    });

    // A Node's kind is the File type of its file: the File types whose `nodes` is true.
    suite('Kinds of Node', () => {
        teardown(() => useShippedFileTypes());

        /** The names of the Nodes of a kind in the store. */
        function namesOf(kind: string): string[] {
            return store
                .nodesOf(kind)
                .map(({ name }) => name.text)
                .sort();
        }

        test('a File type with nodes that no code names gives Nodes, Links and missing-node Findings', async () => {
            setSettings(defaultSettings({ checkLevel: () => 'warning' }));
            setFileTypes({
                ...shippedFileTypes(),
                widget: { title: 'Widget', plugin: 'MythicMobs', folder: 'Widgets', nodes: true },
            });
            const widgets = 'file:///w/MythicMobs/Widgets/w.yml';
            workspace.save(widgets, 'Gear:\n  Size: 1\nCog:\n  # @widget: Missing\n  Size: 2\n');
            workspace.save(mobFile('m.yml'), 'Zed:\n  # @widget: Gear\n  Type: ZOMBIE\n');

            await sync.scan();

            assert.deepStrictEqual(namesOf('widget'), ['Cog', 'Gear']);
            const zed = store.getNode('mob', 'Zed')!;
            assert.deepStrictEqual(
                store.linksOf(zed).map(({ link }) => `${link.nodeKinds.join('|')} ${link.name}`),
                ['widget Gear']
            );
            assert.deepStrictEqual(store.findingsOf(mobFile('m.yml')), []);
            assert.deepStrictEqual(
                store.findingsOf(widgets).map(({ check, message }) => `${check}: ${message}`),
                ['missing-node: Unresolved widget at Cog -> Missing']
            );
        });

        test('a File type whose nodes is absent, or false, gives no Nodes', async () => {
            const types = shippedFileTypes();
            assert.strictEqual(types['config-mobs'].nodes, undefined);
            setFileTypes({ ...types, mob: { ...types.mob, nodes: false } });
            const config = 'file:///w/MythicMobs/config/config-mobs.yml';
            workspace.save(config, 'Zed:\n  Type: ZOMBIE\n');
            workspace.save(mobFile('a.yml'), mob('AMob'));

            await sync.scan();

            assert.strictEqual(getFileType(config)?.key, 'config-mobs');
            assert.strictEqual(store.nodeCount(), 0);
        });
    });

    // The Datasets that the extension ships, loaded as activate() loads them.
    suite('A new set of Datasets', () => {
        let storage: string;
        let stopReadingAgain: () => void;

        suiteSetup(() => {
            storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
        });

        suiteTeardown(() => fs.rmSync(storage, { recursive: true }));

        /** What the sync does for the last set of Datasets put in use. */
        let readingAgain: Promise<boolean> | undefined;
        let customDatasets: CustomDataset[];

        // As the extension does: each new set of Datasets has the sync read the store again.
        setup(() => {
            readingAgain = undefined;
            customDatasets = [];
            stopReadingAgain = onDidPutInUse(() => {
                readingAgain = sync.datasetsPutInUse();
            });
        });

        teardown(async function () {
            this.timeout(60000);
            stopReadingAgain();
            if (customDatasets.length > 0) {
                customDatasets = [];
                setSettings(defaultSettings());
                await readAndUseDatasets(nodeDatasetHost(storage));
            }
        });

        /** Loads the shipped Datasets, with these Custom datasets, and waits for the sync. */
        async function load(...entries: CustomDataset[]): Promise<void> {
            customDatasets = entries;
            setSettings(defaultSettings({ customDatasets: () => Promise.resolve(customDatasets) }));
            assert.ok(
                await readAndUseDatasets(nodeDatasetHost(storage)),
                'a later load replaced it'
            );
            assert.ok(readingAgain, 'the sync did not read the store again');
            await readingAgain;
        }

        test('a set that adds a File type with nodes reads the closed files of that type, without a restart', async function () {
            this.timeout(60000);
            const widgets = 'file:///w/MythicMobs/ZzzWidgets/w.yml';
            workspace.save(widgets, 'Gear:\n  Size: 1\n');
            workspace.save(mobFile('m.yml'), mob('AMob'));
            await sync.scan();
            assert.deepStrictEqual(store.nodesOf('zzzwidget'), []);
            const file = path.join(storage, 'widgets.json');
            const zzzwidget = { title: 'ZzzWidget', plugin: 'MythicMobs', folder: 'ZzzWidgets' };
            fs.writeFileSync(
                file,
                JSON.stringify({
                    shape: 3,
                    datasets: {
                        'meta/filetypes.json': { zzzwidget: { ...zzzwidget, nodes: true } },
                    },
                })
            );

            await load({ source: 'File', pathOrUrl: URI.file(file).toString() });

            assert.deepStrictEqual(
                store.nodesOf('zzzwidget').map(({ name, uri }) => `${name.text} ${uri}`),
                [`Gear ${widgets}`]
            );
            assert.deepStrictEqual(mobNames(), ['AMob']);
        });

        test('a set that adds a File type with nodes, whose search fails, has the next set read the closed files of that type', async function () {
            this.timeout(60000);
            const widgets = 'file:///w/MythicMobs/ZzzWidgets/w.yml';
            workspace.save(widgets, 'Gear:\n  Size: 1\n');
            await sync.scan();
            const file = path.join(storage, 'searchfails.json');
            fs.writeFileSync(
                file,
                JSON.stringify({
                    shape: 3,
                    datasets: {
                        'meta/filetypes.json': {
                            zzzwidget: {
                                title: 'ZzzWidget',
                                plugin: 'MythicMobs',
                                folder: 'ZzzWidgets',
                                nodes: true,
                            },
                        },
                    },
                })
            );
            const entry: CustomDataset = { source: 'File', pathOrUrl: URI.file(file).toString() };
            workspace.failNextSearch();
            customDatasets = [entry];
            setSettings(defaultSettings({ customDatasets: () => Promise.resolve(customDatasets) }));
            assert.ok(await readAndUseDatasets(nodeDatasetHost(storage)));
            await assert.rejects(readingAgain!, /Cannot search the workspace/);
            assert.deepStrictEqual(store.nodesOf('zzzwidget'), []);

            await load(entry);

            assert.deepStrictEqual(
                store.nodesOf('zzzwidget').map(({ name, uri }) => `${name.text} ${uri}`),
                [`Gear ${widgets}`]
            );
        });

        test("turning a File type's Plugin off forgets the Nodes of its files, and turning it back on reads its closed files again", async function () {
            this.timeout(60000);
            const [kind, { plugin, folder }] = shippedNodeFileTypeOfOtherPlugin();
            const file = `file:///w/MythicMobs/${folder}/x.yml`;
            workspace.save(file, 'Gear:\n  Size: 1\n');
            workspace.save(mobFile('m.yml'), mob('AMob'));
            await sync.scan();
            const nodesOfKind = () => store.nodesOf(kind).map(({ name }) => name.text);
            assert.deepStrictEqual(nodesOfKind(), ['Gear']);

            setSettings(defaultSettings({ isPluginEnabled: (named) => named !== plugin }));
            assert.ok(await readAndUseDatasets(nodeDatasetHost(storage)));
            await readingAgain;

            assert.deepStrictEqual(nodesOfKind(), []);
            assert.deepStrictEqual(mobNames(), ['AMob']);

            await load();

            assert.deepStrictEqual(nodesOfKind(), ['Gear']);
        });

        test('a File type with nodes that a set takes out while the search for its files is pending has the set that adds it again read its closed files', async function () {
            this.timeout(60000);
            const widgets = 'file:///w/MythicMobs/ZzzWidgets/w.yml';
            workspace.save(widgets, 'Gear:\n  Size: 1\n');
            await sync.scan();
            const file = path.join(storage, 'takenout.json');
            fs.writeFileSync(
                file,
                JSON.stringify({
                    shape: 3,
                    datasets: {
                        'meta/filetypes.json': {
                            zzzwidget: {
                                title: 'ZzzWidget',
                                plugin: 'MythicMobs',
                                folder: 'ZzzWidgets',
                                nodes: true,
                            },
                        },
                    },
                })
            );
            const entry: CustomDataset = { source: 'File', pathOrUrl: URI.file(file).toString() };
            const releaseSearch = workspace.holdNextSearch();
            customDatasets = [entry];
            setSettings(defaultSettings({ customDatasets: () => Promise.resolve(customDatasets) }));
            assert.ok(await readAndUseDatasets(nodeDatasetHost(storage)));
            const searching = readingAgain!;

            await load();
            releaseSearch();
            await searching;
            await load(entry);

            assert.deepStrictEqual(
                store.nodesOf('zzzwidget').map(({ name, uri }) => `${name.text} ${uri}`),
                [`Gear ${widgets}`]
            );
        });

        test('a set that adds a File type with nodes reads no disk when no scan ran', async function () {
            this.timeout(60000);
            workspace.save('file:///w/MythicMobs/ZzzWidgets/w.yml', 'Gear:\n  Size: 1\n');
            const file = path.join(storage, 'unscanned.json');
            fs.writeFileSync(
                file,
                JSON.stringify({
                    shape: 3,
                    datasets: {
                        'meta/filetypes.json': {
                            zzzwidget: {
                                title: 'ZzzWidget',
                                plugin: 'MythicMobs',
                                folder: 'ZzzWidgets',
                                nodes: true,
                            },
                        },
                    },
                })
            );

            await load({ source: 'File', pathOrUrl: URI.file(file).toString() });

            assert.deepStrictEqual(store.nodesOf('zzzwidget'), []);
        });

        // With no scan, a document whose File type goes out of use is read again, when its File
        // type comes back, from the text the store kept: the disk is not read.
        suite('With no scan, a File type out of use and back', () => {
            /** Turns a Plugin off, and waits for the sync. */
            async function turnOff(plugin: string): Promise<void> {
                setSettings(defaultSettings({ isPluginEnabled: (named) => named !== plugin }));
                assert.ok(await readAndUseDatasets(nodeDatasetHost(storage)));
                await readingAgain;
            }

            /** A Custom dataset that adds the File type `zzzwidget`, with nodes. */
            function widgetDataset(): CustomDataset {
                const file = path.join(storage, 'keptwidgets.json');
                fs.writeFileSync(
                    file,
                    JSON.stringify({
                        shape: 3,
                        datasets: {
                            'meta/filetypes.json': {
                                zzzwidget: {
                                    title: 'ZzzWidget',
                                    plugin: 'MythicMobs',
                                    folder: 'ZzzWidgets',
                                    nodes: true,
                                },
                            },
                        },
                    })
                );
                return { source: 'File', pathOrUrl: URI.file(file).toString() };
            }

            test('a saved file whose Plugin is turned off and on again has its Nodes again, with no disk read', async function () {
                this.timeout(60000);
                const [kind, { plugin, folder }] = shippedNodeFileTypeOfOtherPlugin();
                const file = `file:///w/MythicMobs/${folder}/x.yml`;
                const nodesOfKind = () => store.nodesOf(kind).map(({ name }) => name.text);
                assert.strictEqual(
                    sync.documentSaved(file, () => 'Gear:\n  Size: 1\n'),
                    true
                );
                assert.deepStrictEqual(nodesOfKind(), ['Gear']);

                await turnOff(plugin);

                assert.deepStrictEqual(nodesOfKind(), []);
                assert.deepStrictEqual(store.findingsOf(file), []);

                await load();

                assert.deepStrictEqual(nodesOfKind(), ['Gear']);
                assert.deepStrictEqual(workspace.diskUse, { searches: 0, reads: 0, types: 0 });
            });

            test('a saved file of a Custom File type that a set takes out and a later set brings back has its Nodes again, with no disk read', async function () {
                this.timeout(60000);
                const widgets = 'file:///w/MythicMobs/ZzzWidgets/w.yml';
                const entry = widgetDataset();
                await load(entry);
                assert.strictEqual(
                    sync.documentSaved(widgets, () => 'Gear:\n  Size: 1\n'),
                    true
                );

                await load();

                assert.deepStrictEqual(store.nodesOf('zzzwidget'), []);

                await load(entry);

                assert.deepStrictEqual(
                    store.nodesOf('zzzwidget').map(({ name, uri }) => `${name.text} ${uri}`),
                    [`Gear ${widgets}`]
                );
                assert.deepStrictEqual(workspace.diskUse, { searches: 0, reads: 0, types: 0 });
            });

            test('a file saved while its File type is out of use comes back with the text saved last', async function () {
                this.timeout(60000);
                const [kind, { plugin, folder }] = shippedNodeFileTypeOfOtherPlugin();
                const file = `file:///w/MythicMobs/${folder}/x.yml`;
                sync.documentSaved(file, () => 'Gear:\n  Size: 1\n');
                await turnOff(plugin);

                sync.documentSaved(file, () => 'Cog:\n  Size: 2\n');
                await load();

                assert.deepStrictEqual(
                    store.nodesOf(kind).map(({ name }) => name.text),
                    ['Cog']
                );
            });

            test('a file deleted, or under a folder deleted, while its File type is out of use is not read back when it returns', async function () {
                this.timeout(60000);
                const [kind, { plugin, folder }] = shippedNodeFileTypeOfOtherPlugin();
                const under = `file:///w/MythicMobs/${folder}`;
                sync.documentSaved(`${under}/gone.yml`, () => 'Gone:\n  Size: 1\n');
                sync.documentSaved(`${under}/Sub/deep.yml`, () => 'Deep:\n  Size: 1\n');
                sync.documentSaved(`${under}/kept.yml`, () => 'Kept:\n  Size: 1\n');
                await turnOff(plugin);

                assert.strictEqual(sync.filesDeleted([`${under}/gone.yml`, `${under}/Sub`]), true);
                await load();

                assert.deepStrictEqual(
                    store.nodesOf(kind).map(({ name }) => name.text),
                    ['Kept']
                );
            });
        });

        test('reads an open document with unsaved changes from the editor, with its marks', async function () {
            this.timeout(60000);
            const skills = 'file:///w/MythicMobs/Skills/s.yml';
            const saved = 'Skill:\n  Skills:\n  - delay 10\n  - delay 10\n';
            workspace.save(skills, saved);
            await sync.scan();
            const typed = `Other:\n  Skills:\n  - delay 5\n${saved}`;
            workspace.open(skills, typed);
            const linesAdded = {
                range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
                text: 'Other:\n  Skills:\n  - delay 5\n',
            };
            assert.strictEqual(
                sync.documentChanged(skills, () => typed, [linesAdded]),
                true
            );

            assert.ok(
                await readAndUseDatasets(nodeDatasetHost(storage)),
                'a later load replaced it'
            );

            assert.deepStrictEqual(
                store
                    .nodesOf('metaskill')
                    .map(({ name }) => name.text)
                    .sort(),
                ['Other', 'Skill']
            );
            assert.deepStrictEqual(
                store.marksOf(skills).map(({ range }) => range.start.line),
                [2, 5, 6]
            );
        });
    });
});
