/**
 * The one place that finds Links: the places of a config file that name a Node. It reads plain
 * text of a file type. The scan, hover, Go to Definition, the graph and the warnings use it.
 * See "Link" in `GLOSSARY.md`.
 */
import {
    composedEnumHoldsWord,
    type NodeLookup,
    nodeSourcesOf,
} from '@core/datasets/composedEnums';
import { getArgumentEnum, getConditionActions } from '@core/datasets/conditionActions';
import { parseWrittenPlaceholder, PlaceholderNode } from '@core/datasets/ScribePlaceholder';
import { getScribeEnumHandler } from '@core/datasets/ScribeEnum';
import { builtInNamesOf, type FileTypeInfo, isNodeKind, type NodeKind } from '@core/fileType';
import { linesOfKeys, LinesOfKey, readMechanicLines } from '@core/mechanicLine';
import { Schema, SchemaElement, SchemaElementTypes } from '@core/objectInfos';
import { findKeys } from '@core/schemas/schemaElement';
import {
    blankComments,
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
    /**
     * The value of an option whose Schema says `template`: it names a template of the Node, such
     * as `Template: Zed`.
     */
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
    | 'comment';

export interface Link {
    kind: LinkKind;
    /**
     * The kinds of Node it may name: one, or each that its Enum draws from after the same
     * prefix, in the order of its parts (`drop`: an item, then a droptable).
     */
    nodeKinds: NodeKind[];
    name: string;
    /**
     * The Enum whose word names it, and the word as written, its prefix and all: the Link names
     * something when the Enum holds the word, as `drop` holds a drop type such as `exp`.
     */
    fromEnum?: { identifier: string; word: string };
    /** Where the name starts and ends in the text. */
    start: number;
    end: number;
    /** The option that names it, for an option or a template. */
    option?: string;
    /** The option's Schema says `unique`: its values must not repeat a name. */
    unique?: true;
}

/** The kinds of Node that a Link may name, as a message writes them: `item or droptable`. */
export function kindsInWords(link: Pick<Link, 'nodeKinds'>): string {
    return link.nodeKinds.join(' or ');
}

/** What the Links of a text depend on in its file type. */
export type LinkFileType = Pick<FileTypeInfo, 'key' | 'schema' | 'lineKeys'>;

// --- The Enums of Nodes ---

/** A word that names a Node: the kinds it may name, the name, and the Enum it is a word of. */
type NamedWord = Pick<Link, 'nodeKinds' | 'fromEnum'> & { word: Word };

/** A word of an Enum that draws from Nodes: the kinds it may name, and the name. */
type EnumName = Required<NamedWord>;

/**
 * What a word of an Enum names, if the Enum draws from Nodes: each kind of the longest prefix
 * that the word has, and the name without it. The `nodes` parts of the Composed Enum say which
 * kinds, in order: `spell` draws from metaskills, `drop` from items and droptables,
 * `reagentvalue` from stats after `stat.`.
 */
function nameInEnum(identifier: string | undefined, word: Word): EnumName | undefined {
    const sources = identifier ? nodeSourcesOf(identifier) : [];
    const prefix = sources
        .map((source) => source.prefix)
        .filter((before) => word.text.startsWith(before))
        .reduce<string | undefined>(
            (longest, before) =>
                longest === undefined || before.length > longest.length ? before : longest,
            undefined
        );
    if (!identifier || prefix === undefined) {
        return undefined;
    }
    return {
        nodeKinds: sources.filter((source) => source.prefix === prefix).map(({ kind }) => kind),
        word: { text: word.text.substring(prefix.length), start: word.start + prefix.length },
        fromEnum: { identifier, word: word.text },
    };
}

/** The Link of a word that names a Node. */
function enumLink(kind: LinkKind, { nodeKinds, word, fromEnum }: NamedWord): Link {
    return { ...newLink(kind, nodeKinds, word.text, word.start), ...(fromEnum && { fromEnum }) };
}

/** Whether an Enum draws from Nodes. */
function namesNodes(identifier: string | undefined): boolean {
    return !!identifier && nodeSourcesOf(identifier).length > 0;
}

/**
 * Whether a name of a kind of Node needs no file: it is in the Enum of its File type's Built-in
 * names, whatever its capital letters. A kind whose Enum is not loaded gives no warnings, so its
 * names count too.
 */
export function isBuiltInName(kind: NodeKind, name: string): boolean {
    const list = builtInNamesOf(kind);
    return list !== undefined && isInList(list, name);
}

/** Whether the name is in the list, whatever its capital letters, or the list is not loaded. */
function isInList(list: string, name: string): boolean {
    const names = getScribeEnumHandler().getEnum(list);
    return !names || names.has(name, true);
}

/**
 * Whether a name that `findLinks` found is a Link. A Built-in name of one of its kinds that no
 * file defines is not: it names no Node, so it gives no graph Node, no Go to Definition target
 * and no warning. A kind whose Enum is not loaded counts as listing it.
 */
export function isLink(
    link: Pick<Link, 'nodeKinds' | 'name'>,
    isDefined: (kind: NodeKind, name: string) => boolean
): boolean {
    return (
        link.nodeKinds.some((kind) => isDefined(kind, link.name)) ||
        !link.nodeKinds.some((kind) => isBuiltInName(kind, link.name))
    );
}

/**
 * Whether a Link names something. A word of a Composed Enum does when the Enum holds it, its
 * prefix and all: a drop type in `drop`, but no metaskill without `Spell: true` in `spell`. Any
 * other Link does when it names a Node of one of its kinds that a file defines, a Built-in name of
 * one of them, or a word that its Enum holds.
 */
export function isNamed(
    link: Pick<Link, 'nodeKinds' | 'name' | 'fromEnum'>,
    nodes: NodeLookup
): boolean {
    const held =
        link.fromEnum && composedEnumHoldsWord(link.fromEnum.identifier, link.fromEnum.word, nodes);
    if (held !== undefined) {
        return held;
    }
    return (
        link.nodeKinds.some(
            (kind) => nodes.getNode(kind, link.name) !== undefined || isBuiltInName(kind, link.name)
        ) ||
        (link.fromEnum !== undefined && isInList(link.fromEnum.identifier, link.fromEnum.word))
    );
}

// --- Finding the Links ---

/**
 * Each Link of a text of the file type, in the order of the rules. Whether a Built-in name is
 * one depends on the other files: see `isLink`.
 */
export function findLinks(text: string, fileType: LinkFileType): Link[] {
    const code = blankComments(text);
    const linesOf = linesOfKeys(fileType);
    return [
        ...findOptionLinks(code, fileType),
        ...findAttributeLinks(code, linesOf),
        ...findSkillLinks(code, linesOf),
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
function newLink(kind: LinkKind, nodeKinds: NodeKind[], name: string, start: number): Link {
    return { kind, nodeKinds, name, start, end: start + name.length };
}

// --- Options ---

function findOptionLinks(text: string, fileType: LinkFileType): Link[] {
    if (!fileType.schema) {
        return [];
    }
    const starts = lineStarts(text);
    const ownKind = isNodeKind(fileType.key) ? fileType.key : undefined;
    return findSchemaLinks(text, fileType.schema, ownKind).map(
        ({ named, option, line, element }) => ({
            ...enumLink(element.template ? 'template' : 'option', {
                ...named,
                word: { ...named.word, start: starts[line] + named.word.start },
            }),
            option,
            ...(element.unique && { unique: true }),
        })
    );
}

interface SchemaLink {
    named: NamedWord;
    option: string;
    line: number;
    /** The option's element in the Schema. */
    element: SchemaElement;
}

/**
 * What the options of a text name, by the Enums in the Schema. The values of an option whose
 * Schema says `template` name Nodes of the file's own kind, whatever its Enum: none in a file
 * whose File type has no Nodes.
 */
function findSchemaLinks(
    text: string,
    schema: Schema,
    ownKind: NodeKind | undefined
): SchemaLink[] {
    const lines = rowsOf(text);
    const links: SchemaLink[] = [];
    for (const { name: option, line, element } of findKeys(text, schema)) {
        if (!element) {
            continue;
        }
        const nameOf = ({ identifier, word }: EnumWord): NamedWord | undefined => {
            if (!element.template) {
                return nameInEnum(identifier, word);
            }
            return ownKind === undefined ? undefined : { nodeKinds: [ownKind], word };
        };
        const add = (found: EnumWord[], at: number) => {
            for (const named of found.map(nameOf)) {
                if (named && NAME.test(named.word.text)) {
                    links.push({ named, option, line: at, element });
                }
            }
        };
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

/** A word of a value, and the Enum of its place in the Schema. */
interface EnumWord {
    identifier: string | undefined;
    word: Word;
}

function findInValue(element: SchemaElement, line: string, from: number): EnumWord[] {
    switch (element.type) {
        case SchemaElementTypes.ENUM:
            return wordsOf(element.dataset, findWords(line, from, /[^\s'"]+/g).slice(0, 1));
        case SchemaElementTypes.CSV:
            return wordsOf(element.dataset, findWords(line, from, /[^\s,'"]+/g));
        case SchemaElementTypes.ENTRY_LIST:
            return findInParts(element.entries, line, from);
        default:
            return [];
    }
}

function findInListLine(element: SchemaElement, line: string, from: number): EnumWord[] {
    if (element.type !== SchemaElementTypes.LIST) {
        return [];
    }
    if (element.entries) {
        return findInParts(element.entries, line, from);
    }
    return wordsOf(element.dataset, findWords(line, from, /[^\s'"]+/g).slice(0, 1));
}

/** `[A, B]`: each element starts after the bracket or a comma. */
function findInInlineList(element: SchemaElement, line: string, from: number) {
    return findWords(line, from, /[^,\]]+/g).flatMap(({ text, start }) =>
        findInListLine(element, line.substring(0, start + text.length), start)
    );
}

function findInParts(parts: SchemaElement[], line: string, from: number): EnumWord[] {
    const words = findParts(line, from);
    return parts.flatMap((part, index) =>
        part.type === SchemaElementTypes.ENUM && words[index]
            ? wordsOf(part.dataset, [words[index]])
            : []
    );
}

function wordsOf(identifier: string | undefined, words: Word[]): EnumWord[] {
    return words.map((word) => ({ identifier, word }));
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
        return here?.on === 'value' && named ? [enumLink('attribute', named)] : [];
    });
}

/**
 * `- skill:Name`, where a mechanic line names a mechanic: under a key of mechanic lines, or in an
 * inline skill list.
 */
function findSkillLinks(text: string, linesOf: LinesOfKey): Link[] {
    const matches = [...text.matchAll(/(?<=-\s)skill:([\w-]+)/g)];
    const places = readMechanicLines(
        text,
        matches.map((match) => match.index),
        linesOf
    );
    return matches.flatMap((match, index) => {
        const here = places[index];
        return here?.on === 'object' && here.object?.metaskill !== undefined
            ? [newLink('skill', ['metaskill'], match[1], match.index + 'skill:'.length)]
            : [];
    });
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
        return named ? [enumLink('conditionAction', named)] : [];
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
                links.push(enumLink('placeholder', named));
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
        const kind = match[1];
        if (!isNodeKind(kind) || !opensCommentRow(text, match.index)) {
            continue;
        }
        const namesStart = match.index + match[0].length - match[2].length;
        for (const name of match[2].matchAll(/[^,\s][^,]*/g)) {
            const text = name[0].trimEnd();
            const start = namesStart + name.index;
            links.push(newLink('comment', [kind], text, start));
        }
    }
    return links;
}
