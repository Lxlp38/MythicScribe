import * as assert from 'assert';

import { splitCursor } from '../cursorMarker';
import type { Check } from '../../../src/core/packageData';
import {
    blankComments,
    isInComment,
    keyRows,
    lineCommentNameAt,
    nodeKeys,
    opensCommentRow,
    rowAt,
    rowStart,
    silenceCheck,
    spaceAfterDash,
    symbolBefore,
    uncommentRows,
} from '../../../src/core/textPlaces';

// Places in plain text: no document, no editor.
suite('Places in a text', () => {
    suite('Rows', () => {
        test('a row is read without its line break', () => {
            assert.strictEqual(rowAt('a\r\nbc\r\n', 4), 'bc');
            assert.strictEqual(rowAt('a\nbc', 2), 'bc');
            assert.strictEqual(rowAt('a\nbc', 0), 'a');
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

        test('a row keeps its indent and a # in a quoted value', () => {
            assert.strictEqual(rowAt('x\n\tb: 1\n', 3), '\tb: 1');
            const text = 'S:\n- message{m="a # b"}\n';
            assert.strictEqual(rowAt(text, text.indexOf('b"')), '- message{m="a # b"}');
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
            assert.strictEqual(opensCommentRow('', 0), false);
        });

        test('a tag opens a comment row in the first row, after a tab and after a CRLF', () => {
            assert.strictEqual(opensCommentRow('#@a', 1), true);
            assert.strictEqual(opensCommentRow('x\r\n\t# @b', 6), true);
            assert.strictEqual(opensCommentRow('#\r\n@c', 3), false);
        });

        test('a tag after a # in a quoted value opens no comment row', () => {
            const text = '- message{m="a # @b"}';
            assert.strictEqual(opensCommentRow(text, text.indexOf('@b')), false);
        });

        test('a description loses the # of each comment row', () => {
            assert.strictEqual(uncommentRows('# one\n#two\n'), ' one\ntwo\n');
            assert.strictEqual(uncommentRows('#a'), 'a');
            assert.strictEqual(uncommentRows(''), '');
        });

        test('a description keeps CRLF rows, indented #s and #s in quoted values', () => {
            assert.strictEqual(uncommentRows('# one\r\n#two\r\n'), ' one\r\ntwo\r\n');
            assert.strictEqual(uncommentRows('\t# c\n'), '\t# c\n');
            assert.strictEqual(uncommentRows('- message{m="a # b"}\n'), '- message{m="a # b"}\n');
        });

        test('blanking the comments keeps every place where it is', () => {
            const text = '# top\r\na: 1 # one\n  b: c#d\n\t# tab\n';
            assert.strictEqual(blankComments(text), '     \r\na: 1      \n  b: c#d\n\t     \n');
        });
    });

    suite('The dash of an entry', () => {
        /** What goes before a value at the `|` marker of a row. */
        function space(marked: string): string | undefined {
            const { text, offset } = splitCursor(marked);
            return spaceAfterDash(text, text.substring(0, offset));
        }

        test('a value right after the dash needs a space, one after a blank none', () => {
            assert.strictEqual(space('  -|'), ' ');
            assert.strictEqual(space('  - |'), '');
            assert.strictEqual(space('  - dam|'), '');
        });

        test('the cursor after no dash, or on a row whose dash has a value already, takes none', () => {
            assert.strictEqual(space('  a: |'), undefined);
            assert.strictEqual(space('  - delay 1 |'), undefined);
            assert.strictEqual(space('  - delay |1'), undefined);
            assert.strictEqual(space('  - x{a=|'), undefined);
        });
    });

    suite('The symbol before the cursor', () => {
        /** The symbol at the `|` marker of a text. */
        function symbol(marked: string, trigger?: string, depth?: number): string {
            const { text, offset } = splitCursor(marked);
            return symbolBefore(text, offset, trigger, depth);
        }

        test('asked by the user, it is the last character before the word at the cursor', () => {
            assert.strictEqual(symbol('- damage @Sel|'), '@');
            assert.strictEqual(symbol('- skill{s=skill:Na|'), '=');
            assert.strictEqual(symbol('Skill|'), '');
        });

        test('typed, it is the character typed', () => {
            assert.strictEqual(symbol('- damage{a|', 'a'), 'a');
            assert.strictEqual(symbol('|', '@'), '');
        });

        test('it looks up to the rows above that it is given, when its row has none', () => {
            assert.strictEqual(symbol('- x{\namount|'), '');
            assert.strictEqual(symbol('- x{\namount|', undefined, 1), '{');
        });
    });

    test('a Node starts at each key in the first column', () => {
        assert.deepStrictEqual(nodeKeys('a:\n  b: 1\n# c:\nd-e:\n- f:\n'), [
            { text: 'a', start: 0 },
            { text: 'd-e', start: 15 },
        ]);
    });

    suite('The line comment', () => {
        /** The text, with the `|` marker taken out, after the quick fix for a Finding at the marker. */
        function silenced(rows: string[], check: Check = 'missing-node'): string[] {
            const { text, offset } = splitCursor(rows.join('\n'));
            const silence = silenceCheck(text, offset, check);
            assert.ok(silence, 'no quick fix');
            const { offset: at, text: inserted } = silence;
            return (text.substring(0, at) + inserted + text.substring(at)).split('\n');
        }

        test('the quick fix writes the comment above the entry, at its indent', () => {
            assert.deepStrictEqual(
                silenced(['a:', '  Skills:', '  - summon{mob=|Zed} @Self', '  - delay 1']),
                [
                    'a:',
                    '  Skills:',
                    '  # mythicscribe-disable-next-line missing-node',
                    '  - summon{mob=Zed} @Self',
                    '  - delay 1',
                ]
            );
        });

        test('the quick fix writes the comment above the first row of a Mechanic line', () => {
            assert.deepStrictEqual(
                silenced([
                    'a:',
                    '  Skills:',
                    '    - skill{s=[',
                    '        - summon{',
                    '            mob=|Zed}',
                    '      ]}',
                ]),
                [
                    'a:',
                    '  Skills:',
                    '    # mythicscribe-disable-next-line missing-node',
                    '    - skill{s=[',
                    '        - summon{',
                    '            mob=Zed}',
                    '      ]}',
                ]
            );
        });

        test('the quick fix writes the comment above a key, and keeps CRLF rows', () => {
            assert.deepStrictEqual(
                silenced(['B:\r', '  Template: A, |A\r', '  Health: 1'], 'duplicate-template'),
                [
                    'B:\r',
                    '  # mythicscribe-disable-next-line duplicate-template\r',
                    '  Template: A, A\r',
                    '  Health: 1',
                ]
            );
        });

        test('the quick fix adds the name to the line comment above the entry', () => {
            assert.deepStrictEqual(
                silenced([
                    'a:',
                    '  Skills:',
                    '  # mythicscribe-disable-next-line unknown-name  ',
                    '  # a comment',
                    '  - summon{',
                    '      mob=|Zed}',
                ]),
                [
                    'a:',
                    '  Skills:',
                    '  # mythicscribe-disable-next-line unknown-name, missing-node  ',
                    '  # a comment',
                    '  - summon{',
                    '      mob=Zed}',
                ]
            );
        });

        test('on a comment row, such as a comment Link, there is no quick fix: no line comment covers it', () => {
            const { text, offset } = splitCursor(
                ['# @mob: |Zed', 'a:', '  Skills:', '  - delay 1'].join('\n')
            );
            assert.strictEqual(silenceCheck(text, offset, 'missing-node'), undefined);
        });

        test('the line comment of an entry above is not added to', () => {
            assert.deepStrictEqual(
                silenced([
                    'a:',
                    '  Skills:',
                    '  # mythicscribe-disable-next-line unknown-name',
                    '  - delay 1',
                    '  - summon{mob=|Zed}',
                ]),
                [
                    'a:',
                    '  Skills:',
                    '  # mythicscribe-disable-next-line unknown-name',
                    '  - delay 1',
                    '  # mythicscribe-disable-next-line missing-node',
                    '  - summon{mob=Zed}',
                ]
            );
        });

        /**
         * Where a name starts and ends that a completion at the marker writes over, and the other
         * names.
         */
        function nameAt(rowWithCursor: string) {
            const { text, offset } = splitCursor(rowWithCursor);
            return lineCommentNameAt(text, offset);
        }

        test('a name is written after the tag and a blank, and after a comma or blank', () => {
            assert.deepStrictEqual(nameAt('  # mythicscribe-disable-next-line |'), {
                start: 35,
                end: 35,
                others: [],
            });
            assert.deepStrictEqual(nameAt('# mythicscribe-disable-next-line missing-node,|'), {
                start: 46,
                end: 46,
                others: ['missing-node'],
            });
            assert.deepStrictEqual(
                nameAt('# mythicscribe-disable-next-line missing-node |, unknown-name'),
                { start: 46, end: 46, others: ['missing-node', 'unknown-name'] }
            );
            assert.deepStrictEqual(nameAt('# mythicscribe-disable-next-line unk|'), {
                start: 33,
                end: 36,
                others: [],
            });
        });

        test('a name in which the cursor is runs to the next comma or blank', () => {
            assert.deepStrictEqual(
                nameAt('# mythicscribe-disable-next-line un|known-name,missing-node'),
                { start: 33, end: 45, others: ['missing-node'] }
            );
            assert.deepStrictEqual(nameAt('# mythicscribe-disable-next-line |unknown-name\r'), {
                start: 33,
                end: 45,
                others: [],
            });
        });

        test('no name is written right after the tag, outside the comment, or after a value', () => {
            assert.strictEqual(nameAt('# mythicscribe-disable-next-line|'), undefined);
            assert.strictEqual(nameAt('#| mythicscribe-disable-next-line '), undefined);
            assert.strictEqual(nameAt('- delay 1 # mythicscribe-disable-next-line |'), undefined);
        });
    });
});
