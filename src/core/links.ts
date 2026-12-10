/**
 * The one place that finds Links: the places of a config file that name a Node. It reads plain
 * text of a file type. The scan, hover, Go to Definition, the graph and the warnings use it.
 * See "Link" in `GLOSSARY.md`.
 */
import { nodeSourcesOf } from '@core/datasets/composedEnums';
import { getArgumentEnum, getConditionActions } from '@core/datasets/conditionActions';
import { parseWrittenPlaceholder, PlaceholderNode } from '@core/datasets/ScribePlaceholder';
import { getScribeEnumHandler } from '@core/datasets/ScribeEnum';
import { type FileTypeInfo, isNodeKind, type NodeKind } from '@core/fileType';
import { linesOfKeys, LinesOfKey, readMechanicLines } from '@core/mechanicLine';
import { Schema, SchemaElement, SchemaElementTypes } from '@core/objectInfos';
import { findKeys } from '@core/schemas/schemaElement';
import {
    blankComments,
    keyRows,
    lineStarts,
    nodeKeys,
    opensCommentRow,
    rowsOf,
    type Word,
} from '@core/textPlaces';

/** Where a Link is written. */
type LinkKind =
    /** The value of an option of a Schema, such as `Mount: Zed`. */
    | 'option'
    /** An option that names the templates of the Node, such as `Template: Zed`. */
    | 'template'
    /** The value of an attribute on a mechanic line, such as `summon{mob=Zed}`. */
    | 'attribute'
    /** `- skill:Name` on a mechanic line. */
    | 'skill'
    /** What a condition action casts, such as `- incombat true cast Name`. */
    | 'conditionAction'
    /** A segment of a placeholder, such as `<caster.stat.Name>`. */
    | 'placeholder'
    /** A comment that says what a Node names, such as `# @mob: Zed`. */
    | 'comment'
    /**
     * The first word of an entry of `Drops`, such as `- exp 10`: an item, but also a
     * droptable or a drop type.
     */
    | 'drop';

export interface Link {
    kind: LinkKind;
    /** The kind of Node it names. */
    registry: NodeKind;
    name: string;
    /** Where the name starts and ends in the text. */
    start: number;
    end: number;
    /** The option that names it, for an option or a template. */
    option?: string;
}

/** What the Links of a text depend on in its file type. */
export type LinkFileType = Pick<FileTypeInfo, 'key' | 'schema' | 'lineKeys'>;

// --- The Enums of Nodes ---

/**
 * What a word of an Enum names, if the Enum draws from Nodes: the first kind whose prefix the
 * word has, and the name without it. The `nodes` parts of the Composed Enum say which kinds, in
 * order: `spell` draws from metaskills, `reagentvalue` from stats after `stat.`.
 */
function nameInEnum(
    identifier: string | undefined,
    word: Word
): { registry: NodeKind; word: Word } | undefined {
    const source = identifier
        ? nodeSourcesOf(identifier).find(({ prefix }) => word.text.startsWith(prefix))
        : undefined;
    return (
        source && {
            registry: source.kind,
            word: {
                text: word.text.substring(source.prefix.length),
                start: word.start + source.prefix.length,
            },
        }
    );
}

/** Whether an Enum draws from Nodes. */
function namesNodes(identifier: string | undefined): boolean {
    return !!identifier && nodeSourcesOf(identifier).length > 0;
}

/** The Enums that list the Built-in names of a kind of Node. */
const builtInLists: Partial<Record<NodeKind, string[]>> = {
    item: ['material'],
    enchantment: ['enchantment'],
    reagent: ['builtinreagent'],
};

/**
 * Whether a name of a kind of Node needs no file: it is in a list of Built-in names, whatever
 * its capital letters. A kind whose list is not loaded gives no warnings, so its names count too.
 */
export function isBuiltInName(registry: NodeKind, name: string): boolean {
    return (builtInLists[registry] ?? []).some((list) => isInList(list, name));
}

/** Whether the name is in the list, whatever its capital letters, or the list is not loaded. */
function isInList(list: string, name: string): boolean {
    const names = getScribeEnumHandler().getEnum(list);
    return !names || names.has(name, true);
}

/** The kinds of Node whose Built-in names are Links only when a file defines the Node. */
const linkedWhenDefined: NodeKind[] = ['reagent', 'enchantment'];

/**
 * Whether a name that `findLinks` found is a Link. A reagent or enchantment name that no file
 * defines and that is a Built-in name is not: it names no Node, so it gives no graph Node, no
 * Go to Definition target and no warning. A kind whose list is not loaded counts as listing it.
 */
export function isLink(
    link: Pick<Link, 'registry' | 'name'>,
    isDefined: (registry: NodeKind, name: string) => boolean
): boolean {
    return (
        !linkedWhenDefined.includes(link.registry) ||
        isDefined(link.registry, link.name) ||
        !isBuiltInName(link.registry, link.name)
    );
}

/** The kinds of Node that a Link may name: a drop may name a droptable too. */
export function kindsOf(link: Pick<Link, 'kind' | 'registry'>): NodeKind[] {
    return link.kind === 'drop' ? [link.registry, 'droptable'] : [link.registry];
}

/**
 * Whether a Link names something: a Node of one of its kinds that a file defines, a Built-in
 * name of one of them, or, for a drop, a drop type (`droptype`, with aliases such as `exp`).
 */
export function isNamed(
    link: Pick<Link, 'kind' | 'registry' | 'name'>,
    isDefined: (registry: NodeKind, name: string) => boolean
): boolean {
    return (
        kindsOf(link).some(
            (registry) => isDefined(registry, link.name) || isBuiltInName(registry, link.name)
        ) ||
        (link.kind === 'drop' && isInList('droptype', link.name))
    );
}

// --- Finding the Links ---

/** The options whose Links are templates, by file type. */
const templateOptions: Record<string, string[]> = {
    mob: ['Template'],
    item: ['Template'],
    stat: ['ParentStats'],
};

/**
 * Each Link of a text of the file type, in the order of the rules. Whether a Built-in name is
 * one depends on the other files: see `isLink`.
 */
export function findLinks(text: string, fileType: LinkFileType): Link[] {
    const code = blankComments(text);
    const linesOf = linesOfKeys(fileType);
    return [
        ...findOptionLinks(code, fileType),
        ...findSpecialOptionLinks(code, fileType.key),
        ...findAttributeLinks(code, linesOf),
        ...findSkillLinks(code),
        ...findConditionActionLinks(code, linesOf),
        ...findPlaceholderLinks(code),
        ...findCommentLinks(text),
    ];
}

/**
 * The Link at an offset of a text, as the user sees it now. Only the Node around the offset is
 * read: from its top-level key to the next one.
 */
export function findLinkAt(text: string, offset: number, fileType: LinkFileType): Link | undefined {
    let start = 0;
    let end = text.length;
    for (const key of nodeKeys(text)) {
        if (key.start <= offset) {
            start = key.start;
        } else {
            end = key.start;
            break;
        }
    }
    const link = findLinks(text.substring(start, end), fileType).find(
        (found) => found.start + start <= offset && offset <= found.end + start
    );
    return link && { ...link, start: link.start + start, end: link.end + start };
}

const NAME = /^[\w-]+$/;

/** A Link of the kind to the name that starts at `start`. */
function newLink(
    kind: LinkKind,
    registry: NodeKind,
    name: string,
    start: number,
    option?: string
): Link {
    return { kind, registry, name, start, end: start + name.length, ...(option && { option }) };
}

// --- Options ---

function findOptionLinks(text: string, fileType: LinkFileType): Link[] {
    if (!fileType.schema) {
        return [];
    }
    const starts = lineStarts(text);
    const templates = templateOptions[fileType.key] ?? [];
    return findSchemaLinks(text, fileType.schema).map(({ registry, word, option, line }) =>
        newLink(
            templates.includes(option)
                ? 'template'
                : option === 'Drops' && registry === 'item'
                  ? 'drop'
                  : 'option',
            registry,
            word.text,
            starts[line] + word.start,
            option
        )
    );
}

interface SchemaLink {
    registry: NodeKind;
    word: Word;
    option: string;
    line: number;
}

/** What the options of a text name, by the Enums in the Schema. */
function findSchemaLinks(text: string, schema: Schema): SchemaLink[] {
    const lines = rowsOf(text);
    const links: SchemaLink[] = [];
    for (const { name: option, line, element } of findKeys(text, schema)) {
        if (!element) {
            continue;
        }
        const add = (found: [NodeKind, Word][], at: number) =>
            found.forEach(([registry, word]) => links.push({ registry, word, option, line: at }));
        if (element.type !== SchemaElementTypes.LIST) {
            add(findInValue(element, lines[line], lines[line].indexOf(':') + 1), line);
            continue;
        }
        if (/^.*?:\s*\[(.*)\]\s*$/.test(lines[line])) {
            add(findInInlineList(element, lines[line], lines[line].indexOf('[') + 1), line);
            continue;
        }
        for (let i = line + 1; i < lines.length; i++) {
            const dash = lines[i].match(/^\s*-\s+/);
            if (dash) {
                add(findInListLine(element, lines[i], dash[0].length), i);
            } else if (lines[i].trim() !== '') {
                break;
            }
        }
    }
    return links;
}

/** The matches of `word` from a place in a line on. */
function findWords(line: string, from: number, word: RegExp): Word[] {
    return [...line.substring(from).matchAll(word)].map((match) => ({
        text: match[0],
        start: from + match.index,
    }));
}

/**
 * The parts of a line from a place on, split at spaces. A `{` up to its next `}` is in the part,
 * spaces and all; a `{` with no `}` after it ends the part. The same words as
 * `/(?:\{[^}]*\}|[^\s{])+/g`, in one pass where that regex rescans the row from every such `{`.
 */
function findParts(line: string, from: number): Word[] {
    const lastClose = line.lastIndexOf('}');
    const parts: Word[] = [];
    let start = from;
    let i = from;
    while (i <= line.length) {
        if (line[i] === '{' && i < lastClose) {
            i = line.indexOf('}', i) + 1;
        } else if (i < line.length && line[i] !== '{' && !/\s/.test(line[i])) {
            i++;
        } else {
            if (i > start) {
                parts.push({ text: line.substring(start, i), start });
            }
            start = ++i;
        }
    }
    return parts;
}

function findInValue(element: SchemaElement, line: string, from: number): [NodeKind, Word][] {
    switch (element.type) {
        case SchemaElementTypes.ENUM:
            return pickNames(element.dataset, findWords(line, from, /[^\s'"]+/g).slice(0, 1));
        case SchemaElementTypes.CSV:
            return pickNames(element.dataset, findWords(line, from, /[^\s,'"]+/g));
        case SchemaElementTypes.ENTRY_LIST:
            return findInParts(element.entries, line, from);
        default:
            return [];
    }
}

function findInListLine(element: SchemaElement, line: string, from: number) {
    if (element.type !== SchemaElementTypes.LIST) {
        return [];
    }
    if (element.entries) {
        return findInParts(element.entries, line, from);
    }
    return pickNames(element.dataset, findWords(line, from, /[^\s'"]+/g).slice(0, 1));
}

/** `[A, B]`: each element starts after the bracket or a comma. */
function findInInlineList(element: SchemaElement, line: string, from: number) {
    return findWords(line, from, /[^,\]]+/g).flatMap(({ text, start }) =>
        findInListLine(element, line.substring(0, start + text.length), start)
    );
}

function findInParts(parts: SchemaElement[], line: string, from: number): [NodeKind, Word][] {
    const words = findParts(line, from);
    return parts.flatMap((part, index) =>
        part.type === SchemaElementTypes.ENUM && words[index]
            ? pickNames(part.dataset, [words[index]])
            : []
    );
}

function pickNames(identifier: string | undefined, words: Word[]): [NodeKind, Word][] {
    return words.flatMap((word) => {
        const named = nameInEnum(identifier, word);
        return named && NAME.test(named.word.text) ? [[named.registry, named.word]] : [];
    });
}

/** Options whose Schema says no Enum, as their values hold more than a name. */
function findSpecialOptionLinks(text: string, fileType: string): Link[] {
    const link = (registry: NodeKind, option: string, name: string, start: number) =>
        newLink('option', registry, name, start, option);
    if (fileType === 'reagent') {
        // `MaxValue: stat.Name`
        return [...text.matchAll(/^[ \t]*(MinValue|MaxValue):[ \t]*stat\.([\w-]+)/gm)].map(
            (match) =>
                link('stat', match[1], match[2], match.index + match[0].length - match[2].length)
        );
    }
    if (fileType === 'archetype') {
        // `Bindings:` and lines of `- <slot> <spell>`
        const links: Link[] = [];
        for (const list of keyRows(text, 'Bindings', 'list')) {
            for (const entry of list.text.matchAll(/^[ \t]*-[ \t]+\S+[ \t]+([\w-]+)/gm)) {
                const at = list.start + entry.index + entry[0].length - entry[1].length;
                links.push(link('metaskill', 'Bindings', entry[1], at));
            }
        }
        return links;
    }
    return [];
}

// --- Mechanic lines ---

/** `summon{mob=Zed}`: the value of an attribute whose Enum names Nodes. */
function findAttributeLinks(text: string, linesOf: LinesOfKey): Link[] {
    const values = [...text.matchAll(/=\s*([\w-]+)(?=\s*[;}])/g)].map((match) => ({
        name: match[1],
        start: match.index + match[0].length - match[1].length,
    }));
    const places = readMechanicLines(
        text,
        values.map(({ start }) => start),
        linesOf
    );
    return values.flatMap(({ name, start }, index) => {
        const here = places[index];
        const named = nameInEnum(here?.attribute?.attribute?.enum?.identifier, {
            text: name,
            start,
        });
        return here?.on === 'value' && named
            ? [newLink('attribute', named.registry, named.word.text, named.word.start)]
            : [];
    });
}

/** `- skill:Name` */
function findSkillLinks(text: string): Link[] {
    return [...text.matchAll(/(?<=-\sskill:)[\w-]+/g)].map((match) =>
        newLink('skill', 'metaskill', match[0], match.index)
    );
}

/** `- incombat true cast Name`, on the lines of a key of conditions. The action is a whole word. */
function findConditionActionLinks(text: string, linesOf: LinesOfKey): Link[] {
    const actions = getConditionActions().filter((action) => namesNodes(getArgumentEnum(action)));
    if (actions.length === 0) {
        return [];
    }
    const escaped = actions.map((action) => action.replace(/[^\w]/g, '\\$&'));
    const regex = new RegExp(`(?<=\\s)(${escaped.join('|')})[ \\t]+([\\w-]+)`, 'gi');
    const matches = [...text.matchAll(regex)];
    const places = readMechanicLines(
        text,
        matches.map((match) => match.index),
        linesOf
    );
    return matches.flatMap((match, index) => {
        if (places[index]?.lines !== 'condition') {
            return [];
        }
        const start = match.index + match[0].length - match[2].length;
        const named = nameInEnum(getArgumentEnum(match[1]), { text: match[2], start });
        return named
            ? [newLink('conditionAction', named.registry, named.word.text, named.word.start)]
            : [];
    });
}

// --- Placeholders and comments ---

/** `<caster.stat.Name>`: each segment whose case is an Enum of Nodes. */
function findPlaceholderLinks(text: string): Link[] {
    const links: Link[] = [];
    for (const match of text.matchAll(/<([\w\-.]+)>/g)) {
        for (const { node, name, start } of parseWrittenPlaceholder(match[1]).segments) {
            const named = nameInEnum(enumOfPlaceholder(node), {
                text: name,
                start: match.index + 1 + start,
            });
            if (named) {
                links.push(
                    newLink('placeholder', named.registry, named.word.text, named.word.start)
                );
            }
        }
    }
    return links;
}

/** A case such as `[Stat]` is an Enum. */
function enumOfPlaceholder(node: PlaceholderNode): string | undefined {
    const identifier = node.value.identifier;
    return identifier.startsWith('[') && identifier.endsWith(']')
        ? identifier.slice(1, -1)
        : undefined;
}

/**
 * `# @mob: A, B` names Nodes. So does `# @mob` above a key: `minion: Zed`. The kind is a whole
 * word, so `# @model: x` names none.
 */
function findCommentLinks(text: string): Link[] {
    const links: Link[] = [];
    // After the kind, before the `:`: a word joined by `-`, or a word after spaces or rows (the
    // key below the comment). Each part starts with a different character, so no text is read
    // twice: a long run of blank rows or letters takes no longer than its length.
    for (const match of text.matchAll(/@(\w+)(?:-[\w-]*\s*|\s+(?:[\w-]+\s*)?)?:(.+)/g)) {
        const registry = match[1];
        if (!isNodeKind(registry) || !opensCommentRow(text, match.index)) {
            continue;
        }
        const namesStart = match.index + match[0].length - match[2].length;
        for (const name of match[2].matchAll(/[^,\s][^,]*/g)) {
            const text = name[0].trimEnd();
            const start = namesStart + name.index;
            links.push(newLink('comment', registry, text, start));
        }
    }
    return links;
}
