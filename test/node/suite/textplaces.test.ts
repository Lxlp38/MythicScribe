import * as assert from 'assert';

import {
    blankComments,
    isInComment,
    keyRows,
    nodeKeys,
    opensCommentRow,
    rowAt,
    rowStart,
    uncommentRows,
} from '../../../src/common/textPlaces';

// Places in plain text: no document, no editor.
suite('Places in a text', () => {
    suite('Rows', () => {
        test('a row is read without its line break', () => {
            assert.strictEqual(rowAt('a\r\nbc\r\n', 4), 'bc');
            assert.strictEqual(rowAt('a\nbc', 2), 'bc');
            assert.strictEqual(rowAt('', 0), '');
        });

        test('an offset on a line break is in the row that the break ends', () => {
            assert.strictEqual(rowAt('\nb', 0), '');
            assert.strictEqual(rowAt('\r\nb', 0), '');
            assert.strictEqual(rowAt('\n\nb', 1), '');
            assert.strictEqual(rowAt('a\nb', 1), 'a');
            assert.strictEqual(rowAt('a\r\nb', 2), 'a');
            assert.strictEqual(rowStart('\nb', 0), 0);
        });
    });

    suite('The rows under a key', () => {
        test('a block ends at the first row that is not deeper', () => {
            const text = 'a:\n  K:\n    x: 1\n\n    # c\n  - y\n  b: 2\n';
            assert.deepStrictEqual(keyRows(text, 'K'), [
                { text: '    x: 1\n\n    # c\n  - y\n', start: text.indexOf('    x') },
            ]);
        });

        test('a block keeps the line breaks of CRLF rows', () => {
            const text = 'a:\r\n  K:\r\n    x: 1\r\n\r\n    # c\r\n  - y\r\n  b: 2\r\n';
            assert.deepStrictEqual(keyRows(text, 'K'), [
                { text: '    x: 1\r\n\r\n    # c\r\n  - y\r\n', start: text.indexOf('    x') },
            ]);
        });

        test('a block reads tab indents', () => {
            const text = '\tK:\n\t\tx: 1\n\ty: 2';
            assert.deepStrictEqual(keyRows(text, 'K'), [{ text: '\t\tx: 1\n', start: 4 }]);
        });

        test('a key in the first row, at the end of the text, or in no text', () => {
            assert.deepStrictEqual(keyRows('K:\n  x: 1', 'K'), [{ text: '  x: 1', start: 3 }]);
            assert.deepStrictEqual(keyRows('K:', 'K'), [{ text: '', start: 2 }]);
            assert.deepStrictEqual(keyRows('', 'K'), []);
        });

        test('a key counts only alone on its row, after its indent', () => {
            const text = 'K: v\nxK:\nK: "a # b"\nK: # c\n  K:  \n  - y\n';
            assert.deepStrictEqual(keyRows(text, 'K'), [
                { text: '  - y\n', start: text.indexOf('  - y') },
            ]);
        });

        test('a block takes a key followed by any blank, a list by spaces and tabs only', () => {
            assert.strictEqual(keyRows('K:\u00a0\n  x', 'K').length, 1);
            assert.strictEqual(keyRows('K:\u00a0\n  x', 'K', 'list').length, 0);
            assert.strictEqual(keyRows('K: \t\r\n- x', 'K', 'list').length, 1);
        });

        test('a list holds blank rows and entries at any indent, and nothing else', () => {
            const text = '  K:\r\n  - a\r\n \t\r\n- b\r\n    - c\r\n  # - d\r\n  - e\r\n';
            assert.deepStrictEqual(keyRows(text, 'K', 'list'), [
                {
                    text: '  - a\r\n \t\r\n- b\r\n    - c\r\n',
                    start: text.indexOf('  - a'),
                },
            ]);
            const deeper = 'K:\n- a\n  x: 1\n- b';
            assert.deepStrictEqual(keyRows(deeper, 'K', 'list'), [{ text: '- a\n', start: 3 }]);
        });

        test('a list ends at a comment row, not at a # in a quoted value', () => {
            const text = 'K:\n  - message{m="a # b"}\n# c\n- x';
            assert.deepStrictEqual(keyRows(text, 'K', 'list'), [
                { text: '  - message{m="a # b"}\n', start: 3 },
            ]);
        });

        test('an indented key just after a list opens no list, as the old regex read it', () => {
            const text = 'K:\n- a\n  K:\n- b\nK:\n- c';
            assert.deepStrictEqual(
                keyRows(text, 'K', 'list').map((rows) => rows.text),
                ['- a\n', '- c']
            );
            assert.strictEqual(keyRows(text, 'K').length, 3);
        });
    });

    suite('Comments', () => {
        test('a character after a # that follows a space is in a comment', () => {
            assert.strictEqual(isInComment('  key: value # comment', 21), true);
            assert.strictEqual(isInComment('  key: value # comment', 13), false);
            assert.strictEqual(isInComment('  key: value', 12), false);
            assert.strictEqual(isInComment('', 0), false);
        });

        test('a # in the first column starts a comment (B7)', () => {
            assert.strictEqual(isInComment('# a comment', 5), true);
        });

        test('a # right after other text starts none', () => {
            assert.strictEqual(isInComment('  key: value# comment', 20), false);
        });

        test('a tag opens a comment row just after its #, or one space after', () => {
            const text = '# @a\n  #\t@b\nx # @c\n#  @d\n';
            assert.strictEqual(opensCommentRow(text, text.indexOf('@a')), true);
            assert.strictEqual(opensCommentRow(text, text.indexOf('@b')), true);
            assert.strictEqual(opensCommentRow(text, text.indexOf('@c')), false);
            assert.strictEqual(opensCommentRow(text, text.indexOf('@d')), false);
            assert.strictEqual(opensCommentRow('@e', 0), false);
        });

        test('a description loses the # of each comment row', () => {
            assert.strictEqual(uncommentRows('# one\n#two\n'), ' one\ntwo\n');
        });

        test('blanking the comments keeps every place where it is', () => {
            const text = '# top\r\na: 1 # one\n  b: c#d\n\t# tab\n';
            assert.strictEqual(blankComments(text), '     \r\na: 1      \n  b: c#d\n\t     \n');
        });
    });

    test('a Node starts at each key in the first column', () => {
        assert.deepStrictEqual(nodeKeys('a:\n  b: 1\n# c:\nd-e:\n- f:\n'), [
            { text: 'a', start: 0 },
            { text: 'd-e', start: 15 },
        ]);
    });
});
