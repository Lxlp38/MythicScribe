/**
 * Places in the plain text of a file: where its lines start, and its text with no comments.
 * The links module and the reader of Nodes count every place from the start of the file.
 */
import * as vscode from 'vscode';

/** The text with each comment turned to spaces, so that places stay where they are. */
export function blankComments(text: string): string {
    return text.replace(
        /(^|[ \t])(#[^\r\n]*)/gm,
        (_, before: string, comment: string) => before + ' '.repeat(comment.length)
    );
}

/** The offset where each line of a text starts. */
export function lineStarts(text: string): number[] {
    const starts = [0];
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
        starts.push(i + 1);
    }
    return starts;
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
