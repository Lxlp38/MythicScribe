import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import * as oniguruma from 'vscode-oniguruma';
import * as textmate from 'vscode-textmate';

const grammarPath = path.join(__dirname, '../../../syntaxes/mythicscript.tmLanguage.json');
const tagScope = 'keyword.control.mythicscript';

/** The grammar of `syntaxes/`, read by the TextMate engine that VS Code uses. */
async function loadGrammar(): Promise<textmate.IGrammar> {
    const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
    await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
    const raw = fs.readFileSync(grammarPath, 'utf8');
    const registry = new textmate.Registry({
        onigLib: Promise.resolve({
            createOnigScanner: (sources) => new oniguruma.OnigScanner(sources),
            createOnigString: (text) => new oniguruma.OnigString(text),
        }),
        loadGrammar: async () => textmate.parseRawGrammar(raw, grammarPath),
    });
    const grammar = await registry.loadGrammar('source.mythicscript');
    assert.ok(grammar, 'the grammar loads');
    return grammar;
}

/** The scopes of the token that starts where `part` starts in `line`. */
function scopesAt(grammar: textmate.IGrammar, line: string, part: string): string[] {
    const offset = line.indexOf(part);
    assert.notStrictEqual(offset, -1, `${part} is in ${line}`);
    const token = grammar
        .tokenizeLine(line, textmate.INITIAL)
        .tokens.find((t) => t.startIndex <= offset && offset < t.endIndex);
    assert.ok(token, `a token covers ${part}`);
    return token.scopes;
}

// `syntaxes/mythicscript.tmLanguage.json`: a comment tag is highlighted where the Link reader
// takes one (`opensCommentRow`), whatever its word.
suite('The grammar of comment tags', () => {
    let grammar: textmate.IGrammar;

    suiteSetup(async () => {
        grammar = await loadGrammar();
    });

    for (const [line, tag] of [
        ['# @mob: A', '@mob'],
        ['# @randomspawn: A, B', '@randomspawn'],
        ['# @augments: A', '@augments'],
        ['#@mobs: A', '@mobs'],
        ['  # @item: X', '@item'],
    ]) {
        test(`highlights ${tag} in "${line}"`, () => {
            assert.ok(scopesAt(grammar, line, tag).includes(tagScope));
        });
    }

    for (const [line, word] of [
        ['# mail me@example.com', '@example'],
        ['## @mob: A', '@mob'],
        ['#  @mob: A', '@mob'],
        ['# see @mob: A', '@mob'],
    ]) {
        test(`leaves ${word} plain in "${line}"`, () => {
            assert.ok(!scopesAt(grammar, line, word).includes(tagScope));
        });
    }
});
