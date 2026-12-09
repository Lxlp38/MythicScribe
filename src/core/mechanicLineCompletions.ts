/**
 * What can be written at a place of a Mechanic line: the objects of a line after its dash, the
 * conditions and their grammar, `?`, `@` and `~` after an object, the targeters, triggers and
 * inline conditions after their prefix, metaskills, and the attributes of an object and their
 * values. It reads the place with `mechanicLine.ts` and `textPlaces.ts`, from plain text.
 */
import {
    type CompletionItem,
    CompletionItemKind,
    InsertTextFormat,
    type Range,
} from 'vscode-languageserver-types';
import { retriggerCompletionsCommand } from '@core/completionCommands';
import {
    getArgumentEnum,
    getConditionActions,
    isConditionAction,
} from '@core/datasets/conditionActions';
import { ScribeMechanicHandler } from '@core/datasets/ScribeMechanic';
import type { LineObjectType } from '@core/datasets/types/Schema';
import type { FileTypeInfo } from '@core/fileType';
import {
    type LineObjectKind,
    linesOfKeys,
    readMechanicLine,
    type MechanicLineHere,
} from '@core/mechanicLine';
import type { NodeStore } from '@core/mythicnodes/nodeStore';
import type { attributeAliasUsedInCompletions } from '@core/packageData';
import { getSettings } from '@core/settings';
import { isInComment, rangesOf, rowAt, rowStart } from '@core/textPlaces';

/** A request for completions at an offset of a text. */
class Request {
    /** The row of the cursor, up to the cursor. */
    readonly before: string;
    private read = false;
    private mechanicLine: MechanicLineHere | undefined;

    constructor(
        readonly text: string,
        readonly offset: number,
        readonly fileType: FileTypeInfo | undefined,
        /** The character typed last; undefined when the user asked for completions. */
        readonly trigger: string | undefined,
        /** The columns of one indent in the editor. */
        readonly indent = 2
    ) {
        this.before = text.substring(rowStart(text, offset), offset);
    }

    /** What is at the cursor on its Mechanic line, by the keys of the file type. */
    get here(): MechanicLineHere | undefined {
        if (!this.read) {
            this.mechanicLine = readMechanicLine(
                this.text,
                this.offset,
                linesOfKeys(this.fileType)
            );
            this.read = true;
        }
        return this.mechanicLine;
    }

    /** The row of the cursor, all of it. */
    get row(): string {
        return rowAt(this.text, this.offset);
    }

    /** The `count` characters before the cursor on its row, or nothing if it has fewer. */
    charsBefore(count: number): string {
        return this.before.length < count ? '' : this.before.slice(-count);
    }

    /**
     * The last character before the cursor that `pattern` takes for a symbol, looking up to
     * `depth` rows above when its row has none.
     */
    symbolBefore(pattern: RegExp, depth = 0): string {
        let end = this.offset;
        for (let rows = 0; rows <= depth; rows++) {
            const start = rowStart(this.text, end);
            const match = this.text.substring(start, end).match(pattern);
            if (match) {
                return match[1];
            }
            if (start === 0) {
                break;
            }
            end = start - 1;
        }
        return '';
    }
}

/** A symbol: the last character that is no word character or `:`, and the word after it. */
const SYMBOL = /([^\w:])[\w:]*$/;
/** A symbol that is no space either. */
const SYMBOL_NOT_SPACE = /([^\w\s:])[\w\s:]*$/;

/** A kind of place on a Mechanic line: the characters whose typing asks it, and what it offers. */
interface Part {
    triggers: string[];
    offer(request: Request): CompletionItem[] | undefined;
}

/** The lines whose entries start with an object of their type, after the dash. */
const objectLines: LineObjectType[] = ['mechanic', 'aigoal', 'aitarget', 'consumeeffect'];

/**
 * After the dash of an entry, the objects of the list's type, or those that a list in a value
 * holds. Asked right after the dash, each puts a space before itself.
 */
const objectsOfLine: Part = {
    triggers: ['-', ' '],
    offer(request) {
        const here = request.here;
        if (!here?.lines || !objectLines.includes(here.lines)) {
            return undefined;
        }
        if (/^\s*-\s*\S+\s/.test(request.row)) {
            return undefined;
        }
        let space = '';
        if (request.trigger === undefined) {
            if (request.symbolBefore(SYMBOL_NOT_SPACE) !== '-') {
                return undefined;
            }
            space = request.charsBefore(1) === '-' ? ' ' : '';
        } else if (request.charsBefore(2) !== '- ') {
            return undefined;
        }
        const type = (here.on === 'object' && here.object?.type) || here.lines;
        const items = ScribeMechanicHandler.registry[type].mechanicCompletions;
        if (space === '') {
            return items;
        }
        const range = rangesOf(request.text)(request.offset, request.offset);
        return items.map((item) => ({
            ...item,
            textEdit: { range, newText: space + (item.insertText ?? item.label) },
        }));
    },
};

/** An item that asks for completions again once inserted. */
function prefix(label: string, detail?: string): CompletionItem {
    return {
        label,
        kind: CompletionItemKind.Function,
        detail,
        command: retriggerCompletionsCommand,
    };
}

/**
 * After an object of a mechanic line and a space, what can start the next one: a condition, a
 * targeter if the line has none, and a trigger if it has none and the file is no metaskill file.
 * After an inline condition, only another.
 */
const nextOfLine: Part = {
    triggers: [' '],
    offer(request) {
        const here = request.here;
        if (here?.lines !== 'mechanic' || request.charsBefore(1) !== ' ') {
            return undefined;
        }
        const objects = here.on === 'line' ? (here.objects ?? []) : [];
        if (objects.length === 0) {
            return undefined;
        }
        const has = (type: LineObjectKind) => objects.some((object) => object.type === type);
        const items = [prefix('?', 'Add a condition to the mechanic line')];
        if (has('inlinecondition')) {
            return items;
        }
        if (!has('targeter')) {
            items.push(prefix('@', 'Add a targeter to the mechanic line'));
        }
        if (!has('trigger') && request.fileType?.key !== 'metaskill') {
            items.push(prefix('~', 'Add a trigger to the mechanic line'));
        }
        return items;
    },
};

/** An item whose snippet asks for completions again once inserted. */
function snippet(label: string, insertText: string): CompletionItem {
    return {
        label,
        kind: CompletionItemKind.Function,
        insertText,
        insertTextFormat: InsertTextFormat.Snippet,
        command: retriggerCompletionsCommand,
    };
}

/** What gives the metaskills by their names: the extension's store. */
type NodeLookup = Pick<NodeStore, 'namedNodesOf'>;

/** The store whose metaskills complete. Until it is set, none. */
let nodes: NodeLookup = { namedNodesOf: () => new Map() };

/** Sets the store whose metaskills the completions offer: the extension's. */
export function setNodesForCompletions(store: NodeLookup): void {
    nodes = store;
}

/** The metaskills of the store, each with the snippet text after its name. */
function metaskills(after: string): CompletionItem[] {
    return [...nodes.namedNodesOf('metaskill').keys()].map((name) => snippet(name, name + after));
}

/**
 * The grammar of a line of conditions, such as `- incombat true && ( onground || inwater )`:
 * after the dash, a bracket or an operator, a condition or a bracket; after a condition, an
 * action or an operator; after an action, an operator, or the metaskill that it takes.
 */
const conditionsOfLine: Part = {
    triggers: ['-', ' ', '(', '|', '&', ')'],
    offer(request) {
        if (request.here?.lines !== 'condition') {
            return undefined;
        }
        const charsBefore = request.charsBefore(2);
        if (charsBefore.length === 0 || charsBefore[1] === '{') {
            return undefined;
        }
        const word = lastWord(request.before);
        if (isConditionAction(word)) {
            return getArgumentEnum(word) === 'metaskill' ? metaskills(' $0') : operators();
        }
        if (['- ', '( ', '| ', '& '].includes(charsBefore)) {
            return [
                ...brackets(request.row),
                ...ScribeMechanicHandler.registry.condition.mechanicCompletions,
            ];
        }
        if ([') ', '} '].includes(charsBefore) || endsWithCondition(request.before)) {
            return [
                ...getConditionActions().map((action) => snippet(action, `${action} $0`)),
                ...operators(),
            ];
        }
        return undefined;
    },
};

/** The last word of a text, between blanks. */
function lastWord(text: string): string {
    const words = text.trim().split(/\s+/);
    return words[words.length - 1];
}

/**
 * Whether `text` ends with a condition and a space: a word, perhaps with braces after it. The
 * same texts as `/\w+(\{.*\})?\s$/`, in one pass where that regex rescans the text from every word.
 */
function endsWithCondition(text: string): boolean {
    return /\w\s$/.test(text) || (/\}\s$/.test(text) && /\w\{/.test(text.slice(0, -2)));
}

/** An open bracket, and a closing one if the row opens more than it closes. */
function brackets(row: string): CompletionItem[] {
    const items = [snippet('(', '( $0 )')];
    const count = (char: string) => row.split(char).length - 1;
    if (count('(') > count(')')) {
        items.push(snippet(')', ') $0'));
    }
    return items;
}

function operators(): CompletionItem[] {
    return [snippet('&&', '&& $0'), snippet('||', '|| $0')];
}

/**
 * Whether the cursor is after one of the symbols: just after it when it was typed, else before the
 * word that follows it, looking up to `depth` rows above.
 */
function isAfter(request: Request, symbols: string[], depth = 0): boolean {
    const symbol =
        request.trigger === undefined
            ? request.symbolBefore(SYMBOL, depth)
            : request.charsBefore(1);
    return symbols.includes(symbol);
}

/** After `@` on a mechanic line, the targeters. */
const targeters: Part = {
    triggers: ['@'],
    offer(request) {
        if (request.here?.lines !== 'mechanic' || !isAfter(request, ['@'])) {
            return undefined;
        }
        return ScribeMechanicHandler.registry.targeter.mechanicCompletions;
    },
};

/** After `~`, the Triggers of the types that the key above runs on, by the Schema of the file. */
const triggers: Part = {
    triggers: ['~'],
    offer(request) {
        const key = request.here?.key;
        const types = key === undefined ? undefined : request.fileType?.triggerTypes.get(key);
        if (!request.fileType?.schema || !types || !isAfter(request, ['~'])) {
            return undefined;
        }
        return ScribeMechanicHandler.registry.trigger
            .getMechanics()
            .filter((trigger) => trigger.implements?.some((type) => types.includes(type)))
            .flatMap((trigger) =>
                trigger.name.map((name) => ({
                    ...snippet(name, `${name} $0`),
                    detail: `${trigger.description}`,
                }))
            );
    },
};

/** What can follow the `?` of an inline condition before its name. */
const conditionPrefixes: Record<string, { after: string[]; next: string[] }> = {
    '?': { after: [' ?'], next: ['~', '~!', '!'] },
    '~': { after: [' ?~'], next: ['!'] },
    '!': { after: [' ?!', '?~!'], next: [] },
};

/** After the `?`, `?!`, `?~` or `?~!` of an inline condition, the conditions, and what can follow. */
const inlineConditions: Part = {
    triggers: ['?', '!', '~'],
    offer(request) {
        if (request.here?.lines !== 'mechanic' || !isAfter(request, ['?', '!', '~'])) {
            return undefined;
        }
        const items: CompletionItem[] = [];
        const prefixes = conditionPrefixes[request.charsBefore(1)];
        if (prefixes) {
            const written = request.charsBefore(prefixes.after[0].length);
            if (!prefixes.after.includes(written)) {
                return undefined;
            }
            items.push(...prefixes.next.map((next) => ({ ...prefix(next), sortText: '0' })));
        }
        return [...items, ...ScribeMechanicHandler.registry.condition.mechanicCompletions];
    },
};

/**
 * After `=[` on a mechanic line, the list of an inline metaskill, on rows of its own one level
 * deeper by the editor's indent. The editor puts the rows after the first at the indent of the row.
 */
const inlineMetaskill: Part = {
    triggers: ['['],
    offer(request) {
        if (request.here?.lines !== 'mechanic' || request.charsBefore(2) !== '=[') {
            return undefined;
        }
        const indentation = ' '.repeat(request.indent);
        return [
            {
                ...snippet('Inline Metaskill', `\n${indentation}- $0\n${indentation}`),
                detail: 'Generate the syntax for an inline metaskill',
            },
        ];
    },
};

/** After `skill:` on a mechanic line, the metaskills. */
const metaskillsOfSkill: Part = {
    triggers: [':'],
    offer(request) {
        if (request.charsBefore(6) !== 'skill:') {
            return undefined;
        }
        // `- skill:` alone on its row is a YAML key: the line is read without its `:`.
        const { text, offset } = request;
        const withoutColon = text.substring(0, offset - 1) + text.substring(offset);
        const here = readMechanicLine(withoutColon, offset - 1, linesOfKeys(request.fileType));
        return here?.lines === 'mechanic' ? metaskills('{$0}') : undefined;
    },
};

/**
 * The name an attribute's completion inserts, and the names its label lists, by the setting
 * `attributeAliasUsedInCompletions`. Undefined for an attribute with no names.
 */
function attributeNames(
    names: string[],
    setting: attributeAliasUsedInCompletions | undefined
): { inserted: string; listed: string[] } | undefined {
    if (names.length === 0) {
        return undefined;
    }
    const pick =
        setting === 'shorter'
            ? (a: string, b: string) => (a.length < b.length ? a : b)
            : setting === 'longer'
              ? (a: string, b: string) => (a.length > b.length ? a : b)
              : undefined;
    if (!pick) {
        return { inserted: names[0], listed: [...names] };
    }
    const inserted = names.reduce(pick, names[0]);
    return { inserted, listed: [inserted, ...names.filter((name) => name !== inserted)] };
}

/** After the brace of an object or a `;` in its braces, the attributes of the object. */
const attributes: Part = {
    triggers: ['{', ';'],
    offer(request) {
        if (!isAfter(request, ['{', ';'], 1) || isDoubledSemicolon(request)) {
            return undefined;
        }
        if (request.charsBefore(2) === '- ') {
            return undefined;
        }
        const here = request.here;
        const mechanic = here?.on === 'attribute' ? here.object?.mechanic : undefined;
        if (!mechanic) {
            return undefined;
        }
        const setting = getSettings().attributeAliasUsedInCompletions();
        return mechanic.getAttributes().flatMap((attribute, index) => {
            const names = attributeNames(attribute.name, setting);
            if (!names) {
                return [];
            }
            const item: CompletionItem = {
                label: names.listed.join(', '),
                kind: CompletionItemKind.Field,
                detail: `${attribute.description}`,
                insertText: `${names.inserted}=`,
                insertTextFormat: InsertTextFormat.Snippet,
                sortText: `${10000 + index}`,
            };
            if (attribute.enum) {
                item.command = retriggerCompletionsCommand;
            }
            return [item];
        });
    },
};

/** After the `=` of an attribute or a `,` in its value, the values of its Enum. */
const attributeValues: Part = {
    triggers: ['=', ','],
    offer(request) {
        if (!isAfter(request, ['=', ','])) {
            return undefined;
        }
        const here = request.here;
        const values = here?.on === 'value' ? here.attribute?.attribute?.enum : undefined;
        if (!values) {
            return undefined;
        }
        return [...values.getDataset()].map(([value, { description }]) => ({
            label: value,
            kind: CompletionItemKind.Enum,
            detail: description,
        }));
    },
};

/** Whether the cursor is after a second `;` in the braces of an object, or a `;` after the brace. */
function isDoubledSemicolon(request: Request): boolean {
    return (
        ['{;', ';;'].includes(request.charsBefore(2)) &&
        isAfter(request, [';'], 1) &&
        request.here?.on === 'attribute'
    );
}

/**
 * The `;` to delete before the completions answer, if the cursor is after a second `;` in the
 * braces of an object, or after a `;` just after the brace: the extension deletes it, then asks
 * for completions again.
 */
export function doubledSemicolonAt(
    text: string,
    offset: number,
    fileType: FileTypeInfo | undefined,
    trigger: string | undefined
): Range | undefined {
    const request = new Request(text, offset, fileType, trigger);
    if (isInComment(request.before, request.before.length) || !isDoubledSemicolon(request)) {
        return undefined;
    }
    return rangesOf(text)(offset - 1, offset);
}

const parts: Part[] = [
    objectsOfLine,
    conditionsOfLine,
    nextOfLine,
    targeters,
    triggers,
    inlineConditions,
    inlineMetaskill,
    metaskillsOfSkill,
    attributes,
    attributeValues,
];

/** Every character whose typing asks for the completions of a Mechanic line. */
export const mechanicLineTriggerCharacters = [...new Set(parts.flatMap((part) => part.triggers))];

/**
 * What can be written at the offset of a Mechanic line of the text, in a file of the type: the
 * items of each kind of place that the typed character asks, or of all when the user asked.
 * Undefined when none answers.
 */
export function mechanicLineCompletionsAt(
    text: string,
    offset: number,
    fileType: FileTypeInfo | undefined,
    trigger: string | undefined,
    place: { indent?: number } = {}
): CompletionItem[] | undefined {
    const request = new Request(text, offset, fileType, trigger, place.indent);
    if (isInComment(request.before, request.before.length)) {
        return undefined;
    }
    let items: CompletionItem[] | undefined;
    for (const part of parts) {
        if (trigger !== undefined && !part.triggers.includes(trigger)) {
            continue;
        }
        const offered = part.offer(request);
        if (offered) {
            items = [...(items ?? []), ...offered];
        }
    }
    return items;
}
