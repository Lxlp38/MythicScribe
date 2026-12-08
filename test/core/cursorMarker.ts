import * as assert from 'assert';

/** The text without its single `|` cursor marker, and the offset where the marker was. */
export function splitCursor(textWithCursor: string): { text: string; offset: number } {
    const offset = textWithCursor.indexOf('|');
    assert.notStrictEqual(offset, -1, 'the text has no | cursor marker');
    assert.strictEqual(textWithCursor.indexOf('|', offset + 1), -1, 'the text has more than one |');
    return { text: textWithCursor.slice(0, offset) + textWithCursor.slice(offset + 1), offset };
}
