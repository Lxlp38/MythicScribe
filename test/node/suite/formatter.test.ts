import * as assert from 'assert';

import {
    addNewLinesInInlineMetaskills,
    type Comment,
    tokenizeComments,
} from '../../../src/common/formatter/formatter';
import { assertQuick, blankRows } from '../../core/quick';

/** The text with its comments taken out, by row, and the comments taken out. */
function tokenize(...rows: string[]): { rows: string[]; comments: Comment[] } {
    const comments: Comment[] = [];
    const text = tokenizeComments({ text: rows.join('\n'), comments });
    return { rows: text.split('\n'), comments };
}

/** The rows of the text once each mechanic and attribute of an inline metaskill has its own. */
function splitInline(...rows: string[]): string[] {
    return addNewLinesInInlineMetaskills({ text: rows.join('\n') }).split('\n');
}

// The steps of the formatter read plain text: no document, no editor.
suite('Formatter', () => {
    suite('Comments', () => {
        test('each comment of a file is kept, with its indent', () => {
            const comment = '#__MYTHICSCRIBE_COMMENT__';
            const inline = '__MYTHICSCRIBE_INLINECOMMENT__';
            assert.deepStrictEqual(
                tokenize(
                    '# A mob that summons minions',
                    'Zed:',
                    '  Type: ZOMBIE # the base mob',
                    '  Health: 20',
                    '',
                    '    # an indented comment',
                    '  Skills: # its skills',
                    '  - message{m="#1"} @self',
                    '  - skill{s=Fireball} @target #  spaced',
                    '#no space'
                ),
                {
                    rows: [
                        ` ${comment}`,
                        'Zed:',
                        `  Type: ZOMBIE${inline}`,
                        '  Health: 20',
                        '',
                        ` ${comment}`,
                        `  Skills${inline}:`,
                        '  - message{m="#1"} @self',
                        `  - skill{s=Fireball} @target${inline}`,
                        ` ${comment}`,
                    ],
                    comments: [
                        {
                            text: '# A mob that summons minions',
                            indent: 0,
                            inline: false,
                            inlinekey: false,
                        },
                        { text: ' # the base mob', indent: 1, inline: true, inlinekey: false },
                        {
                            text: '    # an indented comment',
                            indent: 4,
                            inline: false,
                            inlinekey: false,
                        },
                        { text: ' # its skills', indent: 1, inline: true, inlinekey: true },
                        { text: ' #  spaced', indent: 1, inline: true, inlinekey: false },
                        { text: '#no space', indent: 0, inline: false, inlinekey: false },
                    ],
                }
            );
        });

        test('a file of 50,000 blank rows, or a row of 50,000 spaces, is read at once', () => {
            assertQuick(() => tokenize(blankRows));
            assertQuick(() => tokenize(' '.repeat(50_000)));
        });
    });

    suite('Inline metaskills', () => {
        test('each mechanic and attribute of an inline metaskill gets its own row', () => {
            assert.deepStrictEqual(
                splitInline(
                    'Combo:',
                    '  Skills:',
                    '  - skill{s=[ - delay 5; - message{m="__MYTHICSCRIBE_QUOTED_STRING__"} @self ]} @self',
                    '  - projectile{onTick=[ - effect:particles{p=flame} @origin ];onHit=[ - damage{a=5} ]} @target',
                    '  - skill{s=[',
                    '    - delay 2',
                    '    ]; sync=true} @self',
                    ''
                ),
                [
                    'Combo:',
                    '  Skills:',
                    '  - skill{',
                    's=[',
                    '- delay 5; ',
                    '- message{m="__MYTHICSCRIBE_QUOTED_STRING__"} @self',
                    ']} @self',
                    '  - projectile{',
                    'onTick=[',
                    '- effect:particles{p=flame} @origin',
                    '];',
                    'onHit=[',
                    '- damage{a=5}',
                    ']} @target',
                    '  - skill{',
                    's=[',
                    '- delay 2',
                    '];',
                    'sync=true} @self',
                    '',
                ]
            );
        });

        test('a file of 50,000 blank rows is split at once', () => {
            assertQuick(() => splitInline(`a${blankRows}`));
        });

        test('a row of 50,000 letters is split at once', () => {
            assertQuick(() => splitInline('a'.repeat(50_000)));
        });
    });
});
