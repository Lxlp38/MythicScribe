/**
 * The one reader of a mechanic line, such as `- damage{amount=1} @Self ~onTimer ?incombat`.
 * It reads plain text and says what the cursor is on: which object, of which Object type,
 * which attribute, and whether it is on a name or a value. It reads unfinished lines too.
 */
import { attributeSpecialValues, scriptedEnums } from '@core/datasets/enumSources';
import {
    MythicAttribute,
    MythicMechanic,
    ScribeMechanicHandler,
} from '@core/datasets/ScribeMechanic';
import { lineObjectTypes, type LineObjectType } from '@core/datasets/types/Schema';
import type { FileTypeInfo } from '@core/fileType';
import { keyAliases } from '@core/objectInfos';
import { keyOfLine } from '@core/schemas/schemaElement';
import { isCommentRow, rowEnd, rowStart, startsComment, type Word } from '@core/textPlaces';

/** The Object types of what a mechanic line names. */
export type LineObjectKind = keyof typeof ScribeMechanicHandler.registry;

/** What the lines under a key are, or undefined if they are not mechanic lines. */
export type LinesOfKey = (key: string) => LineObjectType | undefined;

/** A mechanic, targeter, trigger, condition and so on, that a line names. */
interface LineObject {
    /** As written, without its prefix (`@`, `~`, `?`, `?!`, `?~`, `?~!`) or a trigger's argument. */
    name: string;
    /** Unknown for the first word of an entry under a key that holds no mechanic lines. */
    type?: LineObjectKind;
    /** What the dataset says about it, if it knows the name. */
    mechanic?: MythicMechanic;
    /** The metaskill that a `skill:Name` names. */
    metaskill?: string;
    /** Where the name starts and ends in the text. */
    start: number;
    end: number;
}

interface LineAttribute {
    name: string;
    /** What the dataset says about it, if it knows the object and the name. */
    attribute?: MythicAttribute;
    /** Where the name starts and ends in the text. */
    start: number;
    end: number;
}

/** What is at a place of a mechanic line. */
export interface MechanicLineHere {
    /** The key above the line, if there is one. */
    key?: string;
    /** What the key above holds. */
    lines?: LineObjectType;
    /**
     * What the cursor is on: the name of an object (also where a name can start), the name
     * of an attribute, a value, or something else of the line.
     */
    on: 'object' | 'attribute' | 'value' | 'line';
    /** The object whose name the cursor is on, or in whose braces it is. */
    object?: LineObject;
    /** The attribute whose name or value the cursor is on. */
    attribute?: LineAttribute;
    /**
     * Outside braces: the objects that the entry the cursor is in names before the word at the
     * cursor, such as the mechanic, the targeter and the conditions.
     */
    objects?: LineObject[];
}

/**
 * The keys that hold lines of an Object type in a file of the type: only what its Schema
 * says. In a file with no type, the global list of `meta/keyaliases.json` says it.
 */
export function keysOfLines(
    type: Pick<FileTypeInfo, 'lineKeys'> | null | undefined,
    lines: LineObjectType
): string[] {
    return type ? type.lineKeys(lines) : keyAliases[aliasesOf[lines]];
}

/** What the lines under a key are in a file of the type. See `keysOfLines`. */
export function linesOfKeys(type?: Pick<FileTypeInfo, 'lineKeys'> | null): LinesOfKey {
    return (key) => lineObjectTypes.find((lines) => keysOfLines(type, lines).includes(key));
}

const aliasesOf: Record<LineObjectType, keyof typeof keyAliases> = {
    mechanic: 'Skills',
    condition: 'Conditions',
    aigoal: 'AIGoalSelectors',
    aitarget: 'AITargetSelectors',
    consumeeffect: 'ConsumeEffects',
};

/**
 * What is at `offset` of a mechanic line of the text. The line is read from the key above
 * it, so it may span several rows. Undefined on the key itself.
 */
export function readMechanicLine(
    text: string,
    offset: number,
    linesOf: LinesOfKey
): MechanicLineHere | undefined {
    const start = listStart(text, offset, rowOf(text, rowStart(text, offset)), (below) =>
        keyAbove(text, below)
    );
    if (!start) {
        return undefined;
    }
    const list = openList(text, start, linesOf);
    list.reader.readTo(endOfWord(text, offset));
    return { ...list.about, ...list.reader.here(offset) };
}

/** A key, and where its row starts. */
interface KeyAt {
    name: string;
    at: number;
}

/** A row: where it starts, and the key it starts with, if it does. */
interface Row {
    start: number;
    key: ReturnType<typeof keyOfLine>;
}

function rowOf(text: string, start: number): Row {
    return { start, key: keyOfLine(text.substring(start, rowEnd(text, start))) };
}

/** Where the list of lines that holds an offset starts, and its key. */
interface ListStart {
    from: number;
    key?: string;
    /** The key is on the row of the offset, which holds the list after it. */
    onRow: boolean;
}

/**
 * Where the list of lines that holds the offset of the row starts: after the key of the row, or
 * else below the key above the row, which `keyAbove` says. Undefined on the key of the row.
 */
function listStart(
    text: string,
    offset: number,
    row: Row,
    keyAbove: (below: number) => KeyAt | undefined
): ListStart | undefined {
    if (row.key) {
        return offset - row.start <= row.key.end
            ? undefined
            : { from: row.start + row.key.end + 1, key: row.key.name, onRow: true };
    }
    const key = keyAbove(row.start);
    return { from: key ? rowEnd(text, key.at) : 0, key: key?.name, onRow: false };
}

/** A list of lines to read, and what `readMechanicLine` says of all of it. */
interface OpenList {
    reader: Reader;
    about: Pick<MechanicLineHere, 'key' | 'lines'>;
}

function openList(text: string, start: ListStart, linesOf: LinesOfKey): OpenList {
    // The value of a key on its own row, such as `Disguise: x{a=1}`, holds no lines.
    if (start.onRow) {
        return { reader: new Reader(text, start.from), about: { key: start.key } };
    }
    const lines = start.key === undefined ? undefined : linesOf(start.key);
    return { reader: new Reader(text, start.from, lines), about: { key: start.key, lines } };
}

/**
 * What is at each offset, as `readMechanicLine` says, in one pass: each list of lines is read
 * once, from its key to its last offset, rather than once for each offset. The offsets must
 * ascend, as the matches of a regex do: the reading of a list only goes on.
 */
export function readMechanicLines(
    text: string,
    offsets: number[],
    linesOf: LinesOfKey
): (MechanicLineHere | undefined)[] {
    const keys = keysAbove(text);
    let row: Row | undefined;
    let list: (OpenList & { from: number }) | undefined;
    return offsets.map((offset) => {
        const end = endOfWord(text, offset);
        // At the end of its reading, the reader decides on text it has not read yet: whether a
        // `-` or a line break just before the end starts an entry. Going on from such an end
        // could differ from reading to a later end at once, so an empty word or a `-` is read on
        // its own.
        const word = text.substring(offset, end);
        if (word === '' || word === '-') {
            return readMechanicLine(text, offset, linesOf);
        }
        const startOfRow = rowStart(text, offset);
        if (row?.start !== startOfRow) {
            row = rowOf(text, startOfRow);
        }
        const start = listStart(text, offset, row, keys);
        if (!start) {
            return undefined;
        }
        if (list?.from !== start.from) {
            list = { from: start.from, ...openList(text, start, linesOf) };
        }
        list.reader.readTo(end);
        return { ...list.about, ...list.reader.here(offset) };
    });
}

/**
 * Every name that the Mechanic lines of a text give an Object type, in the order of the text: the
 * first word of each entry, `@targeter`, `~trigger`, `?inlinecondition`, and the same in the lists
 * of a value. Only the lists under a key that holds Mechanic lines are read, each once.
 */
export function objectsOfMechanicLines(text: string, linesOf: LinesOfKey): LineObject[] {
    const objects: LineObject[] = [];
    const keys = allKeys(text);
    keys.forEach((key, index) => {
        const lines = linesOf(key.name);
        if (!lines) {
            return;
        }
        const reader = new Reader(text, rowEnd(text, key.at), lines, (object) =>
            objects.push(object)
        );
        reader.readTo(keys[index + 1]?.at ?? text.length);
        reader.finish();
    });
    return objects;
}

/** Each key of the text, in order. */
function allKeys(text: string): KeyAt[] {
    const keys: KeyAt[] = [];
    for (let start = 0; start < text.length; start = rowEnd(text, start) + 1) {
        const key = keyOfLine(text.substring(start, rowEnd(text, start)));
        if (key) {
            keys.push({ name: key.name, at: start });
        }
    }
    return keys;
}

/**
 * Says the key above a row, as `keyAbove` does, for rows in ascending order. It reads every row of
 * the text once, for all the rows asked; `keyAbove` reads up from one row, which is quicker for a
 * single row.
 */
function keysAbove(text: string): (below: number) => KeyAt | undefined {
    const keys = allKeys(text);
    let next = 0;
    return (below) => {
        while (next < keys.length && keys[next].at < below) {
            next++;
        }
        return keys[next - 1];
    };
}

/**
 * The nearest key in a row above the row that starts at `below`, read up from that row. For many
 * rows in ascending order, `keysAbove` gives the same keys reading each row once.
 */
function keyAbove(text: string, below: number): KeyAt | undefined {
    let end = below - 1;
    while (end > 0) {
        const start = rowStart(text, end);
        const key = keyOfLine(text.substring(start, end));
        if (key) {
            return { name: key.name, at: start };
        }
        end = start - 1;
    }
    return undefined;
}

/** Ends a word, a name or a value: all but the spaces are taken by the reader. */
const STOPS = new Set('{}[]()|&;,="');
const isSpace = (char: string) => char === ' ' || char === '\t' || char === '\r' || char === '\n';

function endOfWord(text: string, offset: number): number {
    let end = offset;
    while (end < text.length && !isSpace(text[end]) && !STOPS.has(text[end])) {
        end++;
    }
    return end;
}

/** Whether a word is the priority of an entry of AI goals or AI targets: a number before its name. */
function isPriority(word: string, list: ListFrame): boolean {
    return (
        (list.type === 'aigoal' || list.type === 'aitarget') &&
        list.expectName &&
        list.objects.length === 0 &&
        /^\d+$/.test(word)
    );
}

/** A list of entries: the lines under a key, or a list in a value. */
interface ListFrame {
    kind: 'list';
    /** What the first word of an entry is. */
    type?: LineObjectKind;
    /** Whether the next word is the name of an object of the type. */
    expectName: boolean;
    /** Ends at a `]`; the lines under a key end with the text. */
    nested: boolean;
    word?: Word;
    /** The objects of the entry that is read, up to its word. */
    objects: LineObject[];
}

/** The braces of an object. */
interface ArgsFrame {
    kind: 'args';
    object?: LineObject;
    attribute?: LineAttribute;
}

/** The value of an attribute, up to the next `;` or `}`. */
interface ValueFrame {
    kind: 'value';
    word?: Word;
    /** Whether it has more than spaces. */
    started: boolean;
}

/** Text that is skipped up to its end: a quote, or braces that are not of an object. */
interface SkipFrame {
    kind: 'skip';
    closer: string;
}

type Frame = ListFrame | ArgsFrame | ValueFrame | SkipFrame;

/** Reads a mechanic line from its start, and keeps what it is in as a stack of frames. */
class Reader {
    private stack: Frame[];
    private at: number;
    /** Where the dash of the entry that is read stands. */
    private entryIndent = Infinity;

    /**
     * @param found Hears each object of a list once its word ends, such as the mechanic and the
     * targeter of an entry.
     */
    constructor(
        private readonly text: string,
        start: number,
        private readonly lines?: LineObjectType,
        private readonly found?: (object: LineObject) => void
    ) {
        this.stack = [this.rootFrame()];
        this.at = start;
    }

    private rootFrame(): ListFrame {
        return { kind: 'list', type: this.lines, expectName: false, nested: false, objects: [] };
    }

    private get top(): Frame {
        return this.stack[this.stack.length - 1];
    }

    readTo(end: number) {
        for (; this.at < end; this.at++) {
            const char = this.text[this.at];
            if (char === '\n') {
                this.newRow(end);
            } else {
                this.read(char, end);
            }
        }
    }

    /**
     * Skips the next row if it is a comment row, and starts over at the dash of a new entry. A
     * comment row is skipped to its end, wherever the reading stops, so that a reading can go on
     * from where it stopped.
     */
    private newRow(end: number) {
        this.endWord();
        const next = this.at + 1;
        if (next >= end) {
            return;
        }
        const nextEnd = rowEnd(this.text, next);
        if (isCommentRow(this.text.substring(next, nextEnd))) {
            // The loop of `readTo` steps onto the row's line break, which reads the row after it.
            this.at = nextEnd - 1;
            return;
        }
        const row = this.text.substring(next, Math.min(nextEnd, end));
        const content = row.trimStart();
        const indent = row.length - content.length;
        if (/^-(\s|$)/.test(content) && indent <= this.entryIndent) {
            this.stack = [this.rootFrame()];
        }
    }

    private read(char: string, end: number) {
        const frame = this.top;
        switch (frame.kind) {
            case 'skip':
                if (char === frame.closer) {
                    this.stack.pop();
                } else if (frame.closer !== '"') {
                    this.skipOpened(char);
                }
                return;
            case 'list':
                return this.readList(frame, char, end);
            case 'args':
                return this.readArgs(frame, char);
            case 'value':
                return this.readValue(frame, char);
        }
    }

    /** Opens a skipped part, if the character opens one. */
    private skipOpened(char: string): boolean {
        const closer = { '{': '}', '[': ']', '"': '"' }[char];
        if (closer) {
            this.stack.push({ kind: 'skip', closer });
        }
        return closer !== undefined;
    }

    private readList(frame: ListFrame, char: string, end: number) {
        if (isSpace(char)) {
            this.endWord();
        } else if (frame.word) {
            this.readListWord(frame, frame.word, char, end);
        } else {
            this.readListStart(frame, char, end);
        }
    }

    /** Goes on with the word that is being read in a list. */
    private readListWord(frame: ListFrame, word: Word, char: string, end: number) {
        if (char === '{') {
            const object = this.objectOf(word, frame);
            this.endWord();
            this.stack.push({ kind: 'args', object });
        } else if (STOPS.has(char)) {
            this.endWord();
            this.readList(frame, char, end);
        } else {
            word.text += char;
        }
    }

    /** Reads the character of a list that is outside of any word. */
    private readListStart(frame: ListFrame, char: string, end: number) {
        const next = this.text[this.at + 1];
        if (char === '-' && (this.at + 1 >= end || isSpace(next))) {
            this.startEntry(frame);
        } else if (startsComment(this.text, this.at)) {
            this.at = rowEnd(this.text, this.at) - 1;
        } else if (char === '(' || char === '|' || char === '&') {
            frame.expectName = true;
        } else if (char === ']' && frame.nested) {
            this.stack.pop();
        } else if (!this.skipOpened(char) && !STOPS.has(char)) {
            frame.word = { text: char, start: this.at };
        }
    }

    /** Starts a new entry of the list, at a `-`. */
    private startEntry(frame: ListFrame) {
        if (!frame.nested) {
            this.entryIndent = this.at - rowStart(this.text, this.at);
        }
        frame.objects = [];
        frame.expectName = true;
    }

    private readArgs(frame: ArgsFrame, char: string) {
        if (char === '}') {
            this.stack.pop();
        } else if (char === ';') {
            frame.attribute = undefined;
        } else if (char === '=') {
            frame.attribute ??= this.attributeOf(frame, '', this.at);
            this.stack.push({ kind: 'value', started: false });
        } else if (isSpace(char)) {
            return;
        } else if (!this.skipOpened(char)) {
            if (frame.attribute && frame.attribute.end === this.at) {
                frame.attribute = this.attributeOf(
                    frame,
                    frame.attribute.name + char,
                    frame.attribute.start
                );
            } else {
                frame.attribute = this.attributeOf(frame, char, this.at);
            }
        }
    }

    private attributeOf(frame: ArgsFrame, name: string, start: number): LineAttribute {
        return {
            name,
            attribute: name ? frame.object?.mechanic?.getAttributeByName(name) : undefined,
            start,
            end: start + name.length,
        };
    }

    private readValue(frame: ValueFrame, char: string) {
        if (char === ';' || char === '}') {
            this.stack.pop();
            this.readArgs(this.top as ArgsFrame, char);
            return;
        }
        if (char === '[' && !frame.started) {
            this.stack.push({
                kind: 'list',
                type: this.listType(),
                expectName: false,
                nested: true,
                objects: [],
            });
        } else if (char === '{' && frame.word) {
            const object = this.objectOf(frame.word);
            this.stack.push(object ? { kind: 'args', object } : { kind: 'skip', closer: '}' });
        } else if (isSpace(char) || char === ',') {
            frame.word = undefined;
            return;
        } else if (!this.skipOpened(char)) {
            if (frame.word) {
                frame.word.text += char;
            } else {
                frame.word = { text: char, start: this.at };
            }
        }
        if (char === '[' || char === '{' || char === '"') {
            frame.word = undefined;
        }
        frame.started = true;
    }

    /**
     * What the entries of a list in the value of the attribute that is read are: conditions, aura
     * components or mechanics, as the attribute says. The list of a known attribute that holds none
     * of them, such as a list of blocks, has no type. An attribute that no Dataset knows, or one of
     * an object that none knows, holds mechanics.
     */
    private listType(): LineObjectKind | undefined {
        const args = this.stack[this.stack.length - 2] as ArgsFrame;
        const attribute = args.attribute?.attribute;
        if (!attribute) {
            return 'mechanic';
        }
        switch (attribute.specialValue) {
            case attributeSpecialValues.conditions:
                return 'condition';
            case attributeSpecialValues.auracomponents:
                return 'auracomponent';
            default:
                return attribute.enumName === scriptedEnums.Metaskill ? 'mechanic' : undefined;
        }
    }

    /** Ends the word at the end of the reading, which no space or line break ends. */
    finish() {
        this.endWord();
    }

    private endWord() {
        const frame = this.top;
        if (frame.kind === 'list' && frame.word) {
            const object = this.objectOf(frame.word, frame);
            if (object) {
                frame.objects.push(object);
                frame.expectName = false;
                this.found?.(object);
            }
            frame.word = undefined;
        } else if (frame.kind === 'value') {
            frame.word = undefined;
        }
    }

    /**
     * The object that a word names, by its prefix. In a list, a word without one names an
     * object of the list's type where a name is expected, or before braces. The number that
     * starts an entry of AI goals or AI targets, such as `- 1 meleeattack`, is its priority.
     */
    private objectOf(word: Word, list?: ListFrame): LineObject | undefined {
        const prefix = word.text.match(/^(@|~|\?~?!?)?/)![0];
        let name = word.text.substring(prefix.length);
        let type: LineObjectKind | undefined;
        if (prefix === '@') {
            type = 'targeter';
        } else if (!list) {
            return undefined;
        } else if (prefix === '~') {
            type = 'trigger';
            name = name.split(':')[0];
        } else if (prefix) {
            type = 'inlinecondition';
        } else if (isPriority(word.text, list)) {
            return undefined;
        } else if (list.expectName || this.text[word.start + word.text.length] === '{') {
            type = list.type;
        } else {
            return undefined;
        }
        const start = word.start + prefix.length;
        return { name, type, ...this.mechanicOf(name, type), start, end: start + name.length };
    }

    private mechanicOf(name: string, type?: LineObjectKind) {
        if (!type) {
            return {};
        }
        const registry = ScribeMechanicHandler.registry[type];
        const mechanic = registry.getMechanicByName(name);
        if (mechanic || type !== 'mechanic' || !name.toLowerCase().startsWith('skill:')) {
            return { mechanic };
        }
        return { mechanic: registry.getMechanicByName('skill'), metaskill: name.substring(6) };
    }

    /** What the cursor is on, once the line is read up to the end of the word at it. */
    here(offset: number): Omit<MechanicLineHere, 'key' | 'lines'> {
        const frame = this.top;
        if (frame.kind === 'list') {
            const object = frame.word
                ? frame.word.start <= offset && this.objectOf(frame.word, frame)
                : frame.expectName && {
                      name: '',
                      type: frame.type,
                      ...this.mechanicOf('', frame.type),
                      start: offset,
                      end: offset,
                  };
            const objects = [...frame.objects];
            return object ? { on: 'object', object, objects } : { on: 'line', objects };
        }
        if (frame.kind === 'value' && frame.word && frame.word.start <= offset) {
            const object = this.objectOf(frame.word);
            if (object) {
                return { on: 'object', object };
            }
        }
        for (let i = this.stack.length - 1; i >= 0; i--) {
            const below = this.stack[i];
            if (below.kind === 'args') {
                const attribute = below.attribute ?? this.attributeOf(below, '', offset);
                return {
                    on: i === this.stack.length - 1 ? 'attribute' : 'value',
                    object: below.object,
                    attribute,
                };
            }
            if (below.kind === 'list') {
                return { on: 'line' };
            }
        }
        return { on: 'line' };
    }
}
