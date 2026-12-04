import * as assert from 'assert';

import { blankComments, isInComment, nodeKeys } from '../../../src/common/textPlaces';

// Places in plain text: no document, no editor.
suite('Places in a text', () => {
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
