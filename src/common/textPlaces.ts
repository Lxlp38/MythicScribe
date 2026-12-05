/**
 * Places in the plain text of a file: where its rows start and end, where its comments are, and
 * where its Nodes start. Other modules ask here instead of writing these rules again.
 * The links module and the reader of Nodes count every place from the start of the file.
 */
import * as vscode from 'vscode';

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
 * The rows under the key in the row that holds the offset, and where they start: the blank and
 * comment rows, the rows indented deeper, and the entries of a list at the key's indent.
 */
export function rowsUnder(text: string, offset: number): Word {
    const indent = indentOf(rowAt(text, offset));
    const start = Math.min(rowEnd(text, offset) + 1, text.length);
    let end = start;
    while (end < text.length) {
        const row = rowAt(text, end);
        const rowIndent = indentOf(row);
        const under =
            row.trim() === '' ||
            isCommentRow(row) ||
            rowIndent > indent ||
            (rowIndent === indent && row[rowIndent] === '-');
        if (!under) {
            break;
        }
        end = Math.min(rowEnd(text, end) + 1, text.length);
    }
    return { text: text.substring(start, end), start };
}

/** How many spaces and tabs a row starts with. */
function indentOf(row: string): number {
    return row.length - row.replace(/^[ \t]*/, '').length;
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

// --- Nodes ---

/** A key in the first column starts a Node. */
const NODE_KEY = /^[\w-]+(?=:)/gm;

/** Each key in the first column of a text: where a Node starts. */
export function nodeKeys(text: string): Word[] {
    return [...text.matchAll(NODE_KEY)].map((match) => ({ text: match[0], start: match.index }));
}

/** Turns offsets of a text into ranges, as a document of that text would. */
export function rangesOf(text: string): (start: number, end: number) => vscode.Range {
    const starts = lineStarts(text);
    const positionAt = (offset: number): vscode.Position => {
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
        return new vscode.Position(low, offset - starts[low]);
    };
    return (start, end) => new vscode.Range(positionAt(start), positionAt(end));
}
