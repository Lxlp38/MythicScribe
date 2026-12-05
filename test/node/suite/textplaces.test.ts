import * as assert from 'assert';

import {
    blankComments,
    isInComment,
    nodeKeys,
    opensCommentRow,
    rowAt,
    rowStart,
    rowsUnder,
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

        test('the rows under a key end at the first row that is not deeper', () => {
            const text = 'a:\n  K:\n    x: 1\n\n    # c\n  - y\n  b: 2\n';
            assert.deepStrictEqual(rowsUnder(text, text.indexOf('K')), {
                text: '    x: 1\n\n    # c\n  - y\n',
                start: text.indexOf('    x'),
            });
            assert.deepStrictEqual(rowsUnder('K:', 0), { text: '', start: 2 });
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
            assert.strictEqual(
                blankComments(text),
                '     \r\na: 1      \n  b: c#d\n\t     \n'
            );
        });
    });

    test('a Node starts at each key in the first column', () => {
        assert.deepStrictEqual(nodeKeys('a:\n  b: 1\n# c:\nd-e:\n- f:\n'), [
            { text: 'a', start: 0 },
            { text: 'd-e', start: 15 },
        ]);
    });
});
