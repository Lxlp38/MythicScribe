import { splitCursor } from '../cursorMarker';
import * as assert from 'assert';
import * as path from 'path';

import * as vscode from 'vscode';

import { waitForMythicScript } from '..';

// The extension itself runs here, on the data it ships with.
suite('Schemas of the real data', () => {
    const MOB = 'mobs/testmob.yml';
    const ITEM = 'items/testitem.yml';
    const root = path.resolve(__dirname, '../../../test/fixtures/mythicmobs');

    async function open(folder: string, text: string): Promise<vscode.TextEditor> {
        const uri = vscode.Uri.file(path.join(root, folder));
        const document = await vscode.workspace.openTextDocument(uri);
        const editor = await vscode.window.showTextDocument(document);
        await waitForMythicScript(document);
        await editor.edit((edit) =>
            edit.replace(new vscode.Range(0, 0, document.lineCount, 0), text)
        );
        return editor;
    }

    /** Where `|` is. Not an offset: the file may have Windows line ends. */
    function cursorIn(text: string): vscode.Position {
        const before = text.substring(0, text.indexOf('|')).split('\n');
        return new vscode.Position(before.length - 1, before[before.length - 1].length);
    }

    /** The completions where `|` is in the text. */
    async function completions(file: string, text: string): Promise<string[]> {
        const editor = await open(file, splitCursor(text).text);
        const list = await vscode.commands.executeCommand<vscode.CompletionList>(
            'vscode.executeCompletionItemProvider',
            editor.document.uri,
            cursorIn(text)
        );
        return list.items.map(({ label }) => (typeof label === 'string' ? label : label.label));
    }

    async function hover(file: string, text: string): Promise<string> {
        const editor = await open(file, splitCursor(text).text);
        const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
            'vscode.executeHoverProvider',
            editor.document.uri,
            cursorIn(text)
        );
        return hovers
            .flatMap(({ contents }) => contents as vscode.MarkdownString[])
            .map(({ value }) => value)
            .join('\n');
    }

    async function assertCompletions(
        file: string,
        text: string,
        ...expected: string[]
    ): Promise<void> {
        const found = await completions(file, text);
        for (const label of expected) {
            assert.ok(found.includes(label), `no ${label} in ${found.slice(0, 40).join()}`);
        }
    }

    suiteSetup(async function () {
        this.timeout(60000);
        await vscode.extensions.getExtension('Lxlp.mythicscribe')!.activate();
        // Words of the open files are no completions of the extension.
        await vscode.workspace
            .getConfiguration('editor')
            .update('wordBasedSuggestions', 'off', vscode.ConfigurationTarget.Global);
        // The data loads in the background, each kind on its own.
        const loaded = [
            [MOB, 'a:\n  |', 'Health'],
            [MOB, 'a:\n  Skills:\n  - message ~|', 'onSpawn'],
            [ITEM, 'a:\n  EquipConditions:\n  - |', 'altitude'],
            ['randomspawns/testspawn.yml', 'a:\n  Reason: |', 'CHUNK_GEN'],
            [ITEM, 'a:\n  Attributes:\n    MainHand:\n      |', 'ATTACK_DAMAGE'],
            [ITEM, 'a:\n  Consumable:\n    ConsumeEffects:\n    - |', 'potion'],
            [ITEM, 'a:\n  Consumable:\n    ConsumeEffects:\n    - |', 'speed'],
            [
                ITEM,
                'a:\n  Consumable:\n    ConsumeEffects:\n    - sound{sound=|',
                'block.anvil.use',
            ],
        ];
        for (const [file, text, label] of loaded) {
            let found: string[] = [];
            for (let i = 0; i < 100 && !found.includes(label); i++) {
                found = await completions(file, text);
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
            assert.ok(found.includes(label), `${label} did not load: ${found.slice(0, 40)}`);
        }
    });

    suiteTeardown(() =>
        vscode.workspace
            .getConfiguration('editor')
            .update('wordBasedSuggestions', undefined, vscode.ConfigurationTarget.Global)
    );

    test('the options of a file and of a section', async () => {
        await assertCompletions(MOB, 'a:\n  |', 'Type', 'BossBar', 'Skills');
        await assertCompletions(MOB, 'a:\n  BossBar:\n    |', 'Title', 'Color');
    });

    test('the values of an Enum, and of a range', async () => {
        await assertCompletions(MOB, 'a:\n  BossBar:\n    Color: |', 'PURPLE');
        await assertCompletions('skills/testskill.yml', 'a:\n  Cooldown: |', '10', '100');
    });

    test('the parts of a line', async () => {
        await assertCompletions(MOB, 'a:\n  DamageModifiers:\n  - |', 'FALL');
        await assertCompletions(MOB, 'a:\n  Equipment:\n  - STONE |', 'HAND');
    });

    test('values separated by commas', async () => {
        const found = await completions('randomspawns/testspawn.yml', 'a:\n  Reason: NATURAL,|');
        assert.ok(found.includes('CHUNK_GEN'), found.slice(0, 40).join());
        assert.ok(!found.includes('NATURAL'));
    });

    test('an option that a section takes from another one', async () => {
        await assertCompletions(ITEM, 'a:\n  Attributes:\n    MainHand:\n      |', 'ATTACK_DAMAGE');
    });

    test('an option below a name that the user chooses', async () => {
        await assertCompletions(MOB, 'a:\n  Trades:\n    first:\n      |', 'Item1', 'Result');
    });

    test('the lines of a list of conditions', async () => {
        await assertCompletions(ITEM, 'a:\n  EquipConditions:\n  - |', 'altitude');
    });

    test('the Triggers of a key', async () => {
        await assertCompletions(MOB, 'a:\n  Skills:\n  - message ~|', 'onSpawn');
    });

    test('the hover of an option in a section', async () => {
        assert.match(await hover(MOB, 'a:\n  BossBar:\n    Ti|tle: x'), /title/i);
    });

    test('the hover of an option below a chosen name', async () => {
        assert.match(await hover(MOB, 'a:\n  Trades:\n    first:\n      Max|Uses: 1'), /MaxUses/);
    });

    test('the Triggers of a key of its own type', async () => {
        const found = await completions(ITEM, 'a:\n  FurnitureSkills:\n  - message ~|');
        assert.ok(found.includes('onInteract'), found.slice(0, 40).join());
        assert.ok(!found.includes('onSpawn'));
    });

    test('a file that is one entry', async () => {
        const CONFIG = 'config/config-mobs.yml';
        await assertCompletions(CONFIG, 'Configuration:\n  |', 'Mobs');
        assert.match(await hover(CONFIG, 'Config|uration:\n  Mobs:\n'), /Configuration/);
    });

    test('a file whose top-level keys are sections of entries', async () => {
        await assertCompletions('worldgen.yml', 'CustomBlocks:\n  ore:\n    |', 'Chance');
    });

    test('a file of named trees', async () => {
        await assertCompletions('talents.yml', 'tree:\n  |', 'Talents');
        await assertCompletions(
            'talents.yml',
            'tree:\n  Talents:\n    first:\n      |',
            'Components'
        );
    });

    test('the cases of a placeholder', async () => {
        await assertCompletions('placeholders.yml', 'a:\n  case:\n    |', 'Conditions', 'Value');
    });

    test('a file that says its type in its name', async () => {
        await assertCompletions('files/any.mob.yml', 'a:\n  |', 'Health');
    });

    /** A set with one bonus, whose fields are written where `fields` says. */
    function bonus(fields: string): string {
        return `Set:\n  Bonuses:\n  - ${fields}`;
    }
    const SETS = 'equipment-sets.yml';

    test('the hover of each field of a list entry (B19)', async () => {
        assert.match(await hover(SETS, bonus('Pie|ces: 2')), /pieces of the set/);
        const stats = bonus('Pieces: 2\n    Sta|ts:\n    - HEALTH 5 ADDITIVE');
        assert.match(await hover(SETS, stats), /stats granted/);
    });

    test('a new line in a list entry (B19)', async () => {
        await assertCompletions(SETS, bonus('Pieces: 2\n    |'), 'Stats', 'Skills');
    });

    test('the values of each field of a list entry (B19)', async () => {
        const SOURCES = 'experience-sources.yml';
        const source = (fields: string) => `kill:\n  Sources:\n  - ${fields}`;
        await assertCompletions(SOURCES, source('PlayerPlaced: |'), 'true', 'false');
        await assertCompletions(
            SOURCES,
            source('Multiplier: 2\n    PlayerPlaced: |'),
            'true',
            'false'
        );
    });

    test('a new line below a key whose name comes from an Enum (B13)', async () => {
        const attributes = 'a:\n  Attributes:\n    All:\n      ATTACK_DAMAGE: 5\n      |';
        await assertCompletions(ITEM, attributes, 'ATTACK_DAMAGE');
    });

    /** A line of the consume effects of an item. */
    function effect(line: string, section = 'Consumable'): string {
        return `a:\n  ${section}:\n    ConsumeEffects:\n    - ${line}`;
    }

    for (const section of ['Consumable', 'DeathProtection']) {
        test(`the consume effects of ${section}`, async () => {
            const names = ['potion', 'removepotion', 'clearalleffects', 'sound', 'randomteleport'];
            await assertCompletions(ITEM, effect('|', section), ...names, 'speed', 'night_vision');
        });

        test(`the attributes of an effect of ${section}`, async () => {
            const found = await completions(ITEM, effect('potion{|', section));
            assert.ok(found.includes('probability, chance, c'), found.slice(0, 40).join());
            // The mechanic of the same name has this one.
            assert.ok(!found.some((label) => label.startsWith('force')), found.join());
        });
    }

    test('a consume effect is no mechanic', async () => {
        const found = await completions(ITEM, effect('|'));
        assert.ok(!found.includes('ignite'), found.slice(0, 40).join());
        assert.ok(!found.includes('anypotioneffect'));
    });

    test('the attributes of an effect with the name of a potion effect', async () => {
        for (const line of ['speed{|', 'SPEED{|', 'speed{duration=60;|']) {
            const found = await completions(ITEM, effect(line));
            assert.ok(found.includes('duration, d'), `${line}: ${found.slice(0, 40).join()}`);
            assert.ok(!found.some((label) => label.startsWith('type')), found.join());
        }
    });

    test('the values of the attributes of consume effects', async () => {
        await assertCompletions(ITEM, effect('potion{type=|'), 'SPEED');
        await assertCompletions(ITEM, effect('removePotion{types=SPEED,|'), 'POISON');
        await assertCompletions(ITEM, effect('sound{sound=|'), 'block.anvil.use');
        await assertCompletions(ITEM, effect('speed{hasicon=|'), 'true', 'false');
    });

    test('the mechanic of the same name keeps its attributes', async () => {
        const found = await completions(MOB, 'a:\n  Skills:\n  - potion{|');
        assert.ok(
            found.some((label) => label.startsWith('force')),
            found.join()
        );
        assert.ok(!found.includes('probability, chance, c'), found.join());
        const mechanics = await completions(MOB, 'a:\n  Skills:\n  - |');
        assert.ok(mechanics.includes('potion'), mechanics.slice(0, 40).join());
        assert.ok(!mechanics.includes('night_vision'));
    });

    test('the hover of a consume effect and of its attributes', async () => {
        const potion = await hover(ITEM, effect('pot|ion{type=SPEED}'));
        assert.match(potion, /Consume Effect/);
        assert.match(potion, /ConsumeEffects\/Potion\)/);
        assert.match(await hover(ITEM, effect('potion{cha|nce=1}')), /probability, chance, c/);
        const speed = await hover(ITEM, effect('spe|ed{duration=60}'));
        assert.match(speed, /`speed`/);
        assert.match(speed, /ConsumeEffects\/PotionEffect/);
        assert.match(await hover(ITEM, effect('speed{dura|tion=60}')), /in ticks/);
    });

    test('the hover of the mechanic of the same name', async () => {
        const potion = await hover(MOB, 'a:\n  Skills:\n  - pot|ion{type=SPEED}');
        assert.match(potion, /Mechanics\/potion/i);
        assert.doesNotMatch(potion, /Consume Effect/);
    });

    test('the condition actions, and what one takes', async () => {
        const SKILL = 'skills/testskill.yml';
        await assertCompletions(
            SKILL,
            'a:\n  Conditions:\n  - day |',
            'castinstead',
            'true',
            'level'
        );
        const taken = await completions(SKILL, 'a:\n  Conditions:\n  - day power |');
        assert.ok(taken.includes('&&'), taken.join());
        assert.ok(!taken.includes('castinstead'));
    });
});
