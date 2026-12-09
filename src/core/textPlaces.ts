/**
 * Places in the plain text of a file: where its rows start and end, where its comments are, where
 * its Nodes start, which symbol the cursor is after, and what follows the dash of an entry. Other
 * modules ask here instead of writing these rules again.
 * The links module and the reader of Nodes count every place from the start of the file.
 */
import { Position, Range } from 'vscode-languageserver-types';

import type { Check } from './packageData';

/** A word of a text, and where it starts. */
export interface Word {
    text: string;
    start: number;
}

// --- Rows ---

/** Where the row that holds the offset starts. A line break is in the row that it ends. */
export function rowStart(text: string, offset: number): number {
    // `lastIndexOf` reads a negative start as 0, and would find a line break at 0.
    return offset <= 0 ? 0 : text.lastIndexOf('\n', offset - 1) + 1;
}

/** Where the row that holds the offset ends: at its line break, or at the end of the text. */
export function rowEnd(text: string, offset: number): number {
    const end = text.indexOf('\n', offset);
    return end === -1 ? text.length : end;
}

/** The offset where each row of a text starts. */
export function lineStarts(text: string): number[] {
    const starts = [0];
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
        starts.push(i + 1);
    }
    return starts;
}

/** The rows of a text, without their line breaks. Row `i` starts at `lineStarts(text)[i]`. */
export function rowsOf(text: string): string[] {
    return text.split(/\r?\n/);
}

/** The row that holds the offset, without its line break. */
export function rowAt(text: string, offset: number): string {
    const end = rowEnd(text, offset);
    return text.substring(rowStart(text, offset), text[end - 1] === '\r' ? end - 1 : end);
}

/**
 * The text with each lone carriage return made a line feed. The editor ends a row at either, and
 * the rows here end at a line feed only: text read from the disk, not from the editor, needs this.
 */
export function withLineFeeds(text: string): string {
    return text.replace(/\r(?!\n)/g, '\n');
}

/** A symbol: the last character that is no word character or `:`, and the word after it. */
const SYMBOL = /([^\w:])[\w:]*$/;

/**
 * The symbol that the cursor is after, as completions ask it: the character typed, or, when the
 * user asks, the last character before the cursor that is no word character or `:`, looking up to
 * `depth` rows above when its row has none. Nothing if there is none.
 */
export function symbolBefore(
    text: string,
    offset: number,
    trigger: string | undefined,
    depth = 0
): string {
    if (trigger !== undefined) {
        return text.substring(rowStart(text, offset), offset).slice(-1);
    }
    let end = offset;
    for (let rows = 0; rows <= depth; rows++) {
        const start = rowStart(text, end);
        const match = SYMBOL.exec(text.substring(start, end));
        if (match) {
            return match[1];
        }
        if (start === 0) {
            break;
        }
        // The row above ends before its line break: `\n`, or `\r\n`.
        end = text[start - 2] === '\r' ? start - 2 : start - 1;
    }
    return '';
}

/** Rows of a text that follow each other, with their line breaks, and where the first starts. */
export interface Rows {
    text: string;
    start: number;
}

/**
 * Which rows under a key are its own:
 * - `block`: the blank and comment rows, the rows indented deeper, and the entries of a list at
 *   the key's indent.
 * - `list`: the rows of spaces and tabs only, and the rows that start with `-` at any indent.
 */
type Under = 'block' | 'list';

/** A row of a `list`: spaces and tabs, then an entry or nothing. */
const LIST_ROW = /^[ \t]*(?:-.*)?$/;

/**
 * The rows under each row that holds `key:` and nothing else but its indent, in the order of the
 * text. In a `block` the key may be followed by any blank, in a `list` by spaces and tabs only.
 */
export function keyRows(text: string, key: string, under: Under = 'block'): Rows[] {
    const found: Rows[] = [];
    const written = `${key}:`;
    let lastListEnd = -1;
    for (let at = text.indexOf(written); at !== -1; at = text.indexOf(written, at + 1)) {
        const start = rowStart(text, at);
        const row = rowAt(text, at);
        const indent = at - start;
        const rest = row.substring(indent + written.length);
        const keyAlone =
            indentOf(row) === indent &&
            (under === 'block' ? rest.trim() === '' : /^[ \t]*$/.test(rest));
        // The regex that read the lists of `Bindings` ate the indent of the row after a list, so an
        // indented key on that row opened no list.
        if (!keyAlone || (under === 'list' && start === lastListEnd && indent > 0)) {
            continue;
        }
        const rows = rowsUnder(text, at, under);
        found.push(rows);
        lastListEnd = rows.start + rows.text.length;
    }
    return found;
}

/** The rows under the key in the row that holds the offset, and where they start. */
function rowsUnder(text: string, offset: number, under: Under): Rows {
    const indent = indentOf(rowAt(text, offset));
    const start = Math.min(rowEnd(text, offset) + 1, text.length);
    let end = start;
    while (end < text.length && isUnder(rowAt(text, end), indent, under)) {
        end = Math.min(rowEnd(text, end) + 1, text.length);
    }
    return { text: text.substring(start, end), start };
}

/** Whether a row is under a key of the indent. */
function isUnder(row: string, indent: number, under: Under): boolean {
    if (under === 'list') {
        return LIST_ROW.test(row);
    }
    const rowIndent = indentOf(row);
    return (
        row.trim() === '' ||
        isCommentRow(row) ||
        rowIndent > indent ||
        (rowIndent === indent && row[rowIndent] === '-')
    );
}

/**
 * The pattern of a row's indent: its spaces and tabs. It is `[ \t]*`, not `\s*`, so that it
 * stays in its row.
 */
export const indentPattern = String.raw`[ \t]*`;
const indentRegex = new RegExp(`^${indentPattern}`);

/** How many spaces and tabs a row starts with. */
function indentOf(row: string): number {
    return row.length - row.replace(indentRegex, '').length;
}

// --- Comments ---

/** Whether a comment starts at the offset: a `#` at the start of a row, or after a space or a tab. */
export function startsComment(text: string, offset: number): boolean {
    return text[offset] === '#' && (offset === 0 || ' \t\r\n'.includes(text[offset - 1]));
}

/** Where the first comment of a row starts, or -1. A comment ends with its row. */
function commentStart(row: string): number {
    for (let at = row.indexOf('#'); at !== -1; at = row.indexOf('#', at + 1)) {
        if (startsComment(row, at)) {
            return at;
        }
    }
    return -1;
}

/** Whether a row holds a comment and nothing else but its indent. */
export function isCommentRow(row: string): boolean {
    const at = commentStart(row);
    return at !== -1 && row.substring(0, at).trim() === '';
}

/** Whether the offset opens a comment row: just after its `#`, or one space or tab after it. */
export function opensCommentRow(text: string, offset: number): boolean {
    const hash = text[offset - 1] === '#' ? offset - 1 : offset - 2;
    if (hash < 0 || text[hash] !== '#' || (hash < offset - 1 && !' \t'.includes(text[hash + 1]))) {
        return false;
    }
    return text.substring(rowStart(text, hash), hash).trim() === '';
}

/** The comment rows in the first column without their `#`: the text of a Node's description. */
export function uncommentRows(text: string): string {
    return text.replace(/^#/gm, '');
}

/** Whether the character of a row is in a comment, or just after its `#`. */
export function isInComment(row: string, character: number): boolean {
    const at = commentStart(row);
    return at !== -1 && at < character;
}

/** The text with each comment turned to spaces, so that places stay where they are. */
export function blankComments(text: string): string {
    let blanked = '';
    let from = 0;
    for (let at = text.indexOf('#'); at !== -1; at = text.indexOf('#', at + 1)) {
        if (!startsComment(text, at)) {
            continue;
        }
        const end = endOfComment(text, at);
        blanked += text.substring(from, at) + ' '.repeat(end - at);
        from = at = end;
    }
    return blanked + text.substring(from);
}

/** Where the comment that starts at the offset ends: before the line break of its row. */
function endOfComment(text: string, offset: number): number {
    const end = rowEnd(text, offset);
    return text[end - 1] === '\r' ? end - 1 : end;
}

// --- The line comment ---

/** The tag of a comment row that silences Checks on the rows below it. */
const DISABLE_NEXT_LINE = 'mythicscribe-disable-next-line';

/** A line comment: its `#`, the tag, then names after a blank, or nothing. */
const LINE_COMMENT = new RegExp(String.raw`^[ \t]*#[ \t]*${DISABLE_NEXT_LINE}(?:[ \t](.*))?$`);

/** The words between the commas and blanks of a list of names. */
function namesIn(list: string): string[] {
    return list.split(/[\s,]+/).filter((name) => name !== '');
}

/** Whether a character parts two names: a comma or a blank. */
function isSeparator(char: string): boolean {
    return char === ',' || char.trim() === '';
}

/** The names that a line comment gives, as written, or undefined for a row that is none. */
function lineCommentNames(row: string): string[] | undefined {
    const match = LINE_COMMENT.exec(row);
    return match ? namesIn(match[1] ?? '') : undefined;
}

/** A line comment of a text: the names it gives, and the rows it covers, `first` to `last`. */
export interface LineComment {
    names: string[];
    first: number;
    last: number;
}

/**
 * Each line comment of a text, on its own row, and the rows it covers: the next row that is no
 * comment row, and when that row starts an entry of a list, such as a Mechanic line that spans
 * several rows, every row of the entry.
 */
export function lineComments(text: string): LineComment[] {
    if (!text.includes(DISABLE_NEXT_LINE)) {
        return [];
    }
    const rows = rowsOf(text);
    const found: LineComment[] = [];
    rows.forEach((row, index) => {
        const names = lineCommentNames(row);
        if (!names) {
            return;
        }
        let first = index + 1;
        while (first < rows.length && isCommentRow(rows[first])) {
            first++;
        }
        if (first < rows.length) {
            found.push({ names, first, last: lastRowOfEntry(rows, first) });
        }
    });
    return found;
}

/** Whether a row starts an entry of a list: a `-`, then a blank or nothing. */
function startsEntry(row: string): boolean {
    return /^-(\s|$)/.test(row.substring(indentOf(row)));
}

/** Whether the dash of a row's entry has a value already, with a blank after it. */
function dashHasValue(row: string): boolean {
    return /^\s*-\s*\S+\s/.test(row);
}

/**
 * What goes before a value written after the dash of an entry, from the row and the row up to the
 * cursor: a space if the cursor is just after the dash, else nothing. `undefined` if the last
 * symbol before the cursor, blanks aside, is no dash, or the dash has a value already.
 */
export function spaceAfterDash(row: string, before: string): string | undefined {
    if (dashHasValue(row) || /([^\w\s:])[\w\s:]*$/.exec(before)?.[1] !== '-') {
        return undefined;
    }
    return before.endsWith('-') ? ' ' : '';
}

/** Whether a row holds nothing but blanks, or a comment. */
function isBlankOrComment(row: string): boolean {
    return row.trim() === '' || isCommentRow(row);
}

/**
 * The last row of the entry that starts at a row: the last row indented deeper than its `-`
 * before a row that is not. A row that starts no entry is its own last row.
 */
function lastRowOfEntry(rows: string[], first: number): number {
    if (!startsEntry(rows[first])) {
        return first;
    }
    const indent = indentOf(rows[first]);
    let last = first;
    for (let index = first + 1; index < rows.length; index++) {
        if (isBlankOrComment(rows[index])) {
            continue;
        }
        if (indentOf(rows[index]) <= indent) {
            break;
        }
        last = index;
    }
    return last;
}

/**
 * The row where the entry that holds a row starts: the farthest row above it, or the row itself,
 * that starts an entry with every row from it down to the row indented deeper than its `-`. A
 * row in no entry, such as a key, is its own first row.
 */
function firstRowOfEntry(rows: string[], row: number): number {
    let first = row;
    let indent = startsEntry(rows[row]) ? indentOf(rows[row]) : Infinity;
    const deepest = indentOf(rows[row]);
    for (let index = row - 1; index >= 0; index--) {
        const above = rows[index];
        if (isBlankOrComment(above) || indentOf(above) >= Math.min(indent, deepest)) {
            continue;
        }
        if (!startsEntry(above)) {
            break;
        }
        first = index;
        indent = indentOf(above);
    }
    return first;
}

/** Text to put in at an offset. */
export interface Insertion {
    offset: number;
    text: string;
}

/**
 * What silences a Check on the row of an offset, as ESLint's quick fix does: the name added to
 * the line comment just above the entry that holds the row, or else a line comment that names
 * it, on a new row above the entry, at its indent. Nothing on a comment row, such as that of a
 * comment Link: a line comment covers no comment row.
 */
export function silenceCheck(text: string, offset: number, check: Check): Insertion | undefined {
    const rows = rowsOf(text);
    const row = rangesOf(text)(offset, offset).start.line;
    if (isCommentRow(rows[row])) {
        return undefined;
    }
    const starts = lineStarts(text);
    const first = firstRowOfEntry(rows, row);
    for (let above = first - 1; above >= 0 && isCommentRow(rows[above]); above--) {
        if (lineCommentNames(rows[above])?.length) {
            return { offset: starts[above] + rows[above].trimEnd().length, text: `, ${check}` };
        }
    }
    const indent = rows[first].substring(0, indentOf(rows[first]));
    const lineBreak = text.includes('\r\n') ? '\r\n' : '\n';
    return { offset: starts[first], text: `${indent}${lineCommentFor(check)}${lineBreak}` };
}

/** The line comment that silences a Check. */
export function lineCommentFor(check: Check): string {
    return `# ${DISABLE_NEXT_LINE} ${check}`;
}

/**
 * Where the name of a line comment at the character of the row starts and ends, and the other
 * names that the comment gives. The name runs to the next comma or blank. Undefined unless the
 * row is a line comment and the character is after its tag and a blank: at the start of a name,
 * or in one.
 */
export function lineCommentNameAt(
    row: string,
    character: number
): { start: number; end: number; others: string[] } | undefined {
    const written = LINE_COMMENT.exec(row.substring(0, character))?.[1];
    if (written === undefined) {
        return undefined;
    }
    let typed = written.length;
    while (typed > 0 && !isSeparator(written[typed - 1])) {
        typed--;
    }
    const rest = /^[^\s,]*/.exec(row.substring(character))![0];
    return {
        start: character - (written.length - typed),
        end: character + rest.length,
        others: [
            ...namesIn(written.substring(0, typed)),
            ...namesIn(row.substring(character + rest.length)),
        ],
    };
}

// --- Nodes ---

/** A key in the first column starts a Node. */
const NODE_KEY = /^[\w-]+(?=:)/gm;

/** Each key in the first column of a text: where a Node starts. */
export function nodeKeys(text: string): Word[] {
    return [...text.matchAll(NODE_KEY)].map((match) => ({ text: match[0], start: match.index }));
}

/** Turns offsets of a text into ranges, as a document of that text would. */
export function rangesOf(text: string): (start: number, end: number) => Range {
    const starts = lineStarts(text);
    const positionAt = (offset: number): Position => {
        let low = 0;
        let high = starts.length - 1;
        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (starts[middle] <= offset) {
                low = middle;
            } else {
                high = middle - 1;
            }
        }
        return Position.create(low, offset - starts[low]);
    };
    return (start, end) => Range.create(positionAt(start), positionAt(end));
}
