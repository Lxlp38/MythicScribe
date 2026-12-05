import * as vscode from 'vscode';
import { parseDocument } from 'yaml';

import { getDefaultIndentation } from '../utils/yamlutils';
import { getLogger } from '../providers/loggerProvider';
import { SchemaElementTypes } from '../objectInfos';
import { getFileType } from '../fileType';
import { findKeys, SchemaKey } from '../schemas/schemaElement';
import { ArrayListNode } from '../utils/genericDataStructures';

export type Comment = {
    text: string;
    indent: number;
    inline: boolean;
    inlinekey: boolean;
};

type FormatterParameters = {
    text: string;
    document: vscode.TextDocument;
    comments: Comment[];
    quoted: string[];
};

export function getFormatter() {
    return vscode.languages.registerDocumentFormattingEditProvider('mythicscript', {
        provideDocumentFormattingEdits(document: vscode.TextDocument): vscode.TextEdit[] {
            try {
                let text = document.getText();
                const comments: Comment[] = [];
                const quoted: string[] = [];

                for (const op of [
                    // Tokenize comments
                    tokenizeComments,

                    // Tokenize quoted strings
                    tokenizeQuoted,

                    // Format YAML file
                    normalizeYamlIndentation,

                    // Add newlines in inline metaskills
                    addNewLinesInInlineMetaskills,

                    // Apply additional formatting rules
                    formatMythicScript,

                    // Restore quoted strings
                    restoreQuoted,

                    // Restore comments
                    restoreComments,
                ]) {
                    text = op({ text, document, comments, quoted });
                }

                // Replace entire document with the newly formatted text
                const fullRange = document.validateRange(
                    new vscode.Range(0, 0, document.lineCount, 0)
                );

                return [vscode.TextEdit.replace(fullRange, text)];
            } catch (error) {
                getLogger().error(error, `Error formatting document: ${document.uri.toString()}`, {
                    silent: true,
                });
                return [];
            }
        },
    });
}

const placeholder = `#__MYTHICSCRIBE_COMMENT__`;
const inlinePlaceholder = `__MYTHICSCRIBE_INLINECOMMENT__`;
// Each comment regex reads one row. Spaces are `[ \t]`, not `\s`, and the spaces before a comment
// start at the first of their run, so that a long run of spaces is read once.
// eslint-disable-next-line no-restricted-syntax -- the formatter keeps its own comment rules (docs/architecture.md)
const placeholderRegex = /((?<![ \t])[ \t]+|^)(#.*?)$/gm;
// eslint-disable-next-line no-restricted-syntax -- the formatter keeps its own comment rules (docs/architecture.md)
const fulllineRegex = /^[ \t]*(#.*?)$/gm;
// eslint-disable-next-line no-restricted-syntax, regexp/no-super-linear-move -- the formatter keeps its own comment rules (docs/architecture.md), and this reads one row, so it is quadratic only in the length of that row
const inlineRegex = /(?<column>:)?(?<indent>\s+)(?<comment>#.*)/;
/** Replaces each comment with a placeholder, and keeps the comment in `par.comments`. */
export function tokenizeComments(par: Pick<FormatterParameters, 'text' | 'comments'>): string {
    const lines = par.text.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const match = line.match(placeholderRegex);
        if (!match) {
            continue;
        }
        const inline = !line.match(fulllineRegex);
        let indent = 0;
        let inlinekey = false;

        if (inline) {
            const inlineMatch = line.match(inlineRegex);
            indent = inlineMatch?.groups?.indent?.length || 0;
            //console.log(inlineMatch, inlineMatch?.groups?.column, inlineMatch?.groups?.indent);
            if (inlineMatch?.groups?.column) {
                lines[i] = line.replace(':', '').replace(placeholderRegex, inlinePlaceholder + ':');
                inlinekey = true;
            } else {
                lines[i] = line.replace(placeholderRegex, inlinePlaceholder);
            }
        } else {
            indent = match[0].indexOf('#');
            lines[i] = line.replace(placeholderRegex, ' ' + placeholder);
        }
        par.comments.push({ text: match[0], indent, inline, inlinekey });
    }

    return lines.join('\n');
}

/** The keys of a text, by line. */
class KeyList extends ArrayListNode<SchemaKey> {
    compare(value1: SchemaKey, value2: SchemaKey | number): boolean {
        return value1.line < (typeof value2 === 'number' ? value2 : value2.line);
    }
}

function restoreComments(par: FormatterParameters): string {
    const schema = getFileType(par.document.uri)?.schema;
    const yamlTree = new KeyList(schema ? findKeys(par.text, schema) : []);
    const lines = par.text.split('\n');

    for (let i = 0; i < lines.length; i++) {
        restoreCommentsExec(lines, i, yamlTree, par.comments);
    }
    return lines.join('\n');
}

function restoreCommentsExec(
    lines: string[],
    i: number,
    yamlTree: KeyList,
    comments: Comment[]
): void {
    // Check for Inline Comments
    if (lines[i].match(inlinePlaceholder)) {
        // Process the inline comment
        const inlineComment = comments.shift();
        if (!inlineComment) {
            getLogger().warn('No inline comment to restore', { silent: true });
            return;
        }
        const inlineKey = inlineComment.inlinekey === true ? ':' : '';
        lines[i] = lines[i].replace(
            inlinePlaceholder + inlineKey,
            inlineKey + generateIndent(inlineComment.indent) + inlineComment.text.trim()
        );
        return;
    }

    // Check for Comments: a row that starts with the placeholder after its indent
    const indent = lines[i].indexOf(placeholder);

    // If no match, return
    if (indent === -1 || lines[i].substring(0, indent).trim() !== '') {
        return;
    }

    // Pick The Comment That Is Gonna Be Used
    const comment = comments.shift();
    if (!comment) {
        getLogger().warn('No comment to restore', { silent: true });
        return;
    }

    // If the original comment had no indent, so should this one
    if (comment.indent === 0) {
        lines[i] = lines[i].replace(generateIndent(indent), '');
        lines[i] = lines[i].replace(placeholder, comment.text.trim());
        return;
    }

    // Otherwise, let's see if we can find the related node
    const relatedNode = yamlTree.getBoundKey(i);
    if (relatedNode) {
        // If a node is found, we need to check for its intended indentation
        let relatedNodeIndent = relatedNode.indent;
        const type = relatedNode.element?.type;

        // If the node is a list, we need to add an extra indentation level
        if (type && type in [SchemaElementTypes.LIST, SchemaElementTypes.KEY_LIST]) {
            relatedNodeIndent += getDefaultIndentation();
        }
        if (indent !== relatedNodeIndent) {
            const adjustedIndent = generateIndent(relatedNodeIndent);
            lines[i] = lines[i]
                .replace(/^\s*/, adjustedIndent)
                .replace(placeholder, comment.text.trim());
            return;
        }
    }
    lines[i] = lines[i].replace(' ' + placeholder, comment.text.trim());
}

function generateIndent(input: number): string {
    if (input < 0) {
        return '';
    }
    return ' '.repeat(input);
}

const quotePlaceholder = `"__MYTHICSCRIBE_QUOTED_STRING__"`;
const quotedRegex = /(['"`]).*?\1/gms;
function tokenizeQuoted(par: FormatterParameters): string {
    return par.text.replaceAll(quotedRegex, (match) => {
        par.quoted.push(match);
        return quotePlaceholder;
    });
}

function restoreQuoted(par: FormatterParameters): string {
    return par.text.replaceAll(quotePlaceholder, () => {
        return par.quoted.shift() || '';
    });
}

function normalizeYamlIndentation(par: FormatterParameters): string {
    try {
        const doc = parseDocument(par.text, {
            keepSourceTokens: true,
            toStringDefaults: {
                doubleQuotedMinMultiLineLength: 99999,
                lineWidth: 0,
                minContentWidth: 0,
                indent: getDefaultIndentation(),
            },
            schema: 'failsafe',
        });
        if (doc.errors) {
            doc.errors.forEach((error) => {
                getLogger().error(error.message, error.name);
                getLogger().debug(`Formatter error: ${error.code} ${error.name} ${error.message}`);
                if (error.stack) {
                    getLogger().trace(error.stack);
                }
            });
        }
        return doc.toString();
    } catch (error) {
        getLogger().error(error, `Error formatting document: ${par.document?.uri.toString()}`, {
            silent: true,
        });
    }
    return par.text;
}

/** Puts each mechanic and attribute of an inline metaskill on its own row. */
export function addNewLinesInInlineMetaskills(par: Pick<FormatterParameters, 'text'>): string {
    // Process the text with all the cool replacements
    const withClosingBreaks = par.text
        .replace(/(?<=[;{])\s*([^\s;{]*)=\s*\[\s*/gm, '\n$1=\[\n') // Add newline before a new inline mechanic
        // Add newline after a closing inline mechanic. A match starts after a character that is
        // neither `"` nor a space, or one space after a `"` or after the start of the text: once
        // per run of spaces and rows, so that a long run is read once.
        .replace(/(?<=[^"\s]|^\s|"\s)\s*\]\s*([;}])/g, '\n]$1');
    return breakBeforeInlineMechanics(withClosingBreaks)
        .replace(/([{;]) ([\w\-_]+)=/gm, '$1\n$2=') // Add newline before a new spaced attribute
        .replace(
            /(?<=[{;])\s*([\w\-_]+)=(\s)([\w\-_]+,)(.*)(\s)([\w\-_]+\s*)(?=[};])/gm,
            (match) => {
                return match.replace(/, /g, ',\n').replace(/= /g, '=\n');
            }
        ) // Add newline for spaced lists
        .replace(/ (?=[;}])/g, '\n') // Add inline for spaced termination character
        .replace(/;(?=}\s)/, ''); // Remove semicolon before closing bracket
}

/**
 * Adds a newline before each new inline mechanic. The regex is sticky (`y`), so each match starts
 * where the last one ended and each character is read once: the dashes that open the row, then the
 * text up to the next mechanic, or else the rest of the row and the row breaks after it. Every
 * character is either `.` or `\s`, so each match before the end of the text takes at least one.
 */
function breakBeforeInlineMechanics(text: string): string {
    const piece = /((?:\s*-(?=\s))*)(?:(.*?)(-\s[\w:-]+[{\s}])|.*\s*)/y;
    let result = '';
    for (let match = piece.exec(text); match?.[0]; match = piece.exec(text)) {
        const [whole, dashes, before, mechanic] = match;
        result += mechanic === undefined ? whole : `${dashes}${before}\n${mechanic}`;
    }
    return result;
}

function formatMythicScript(par: FormatterParameters): string {
    const INDENTATION_LEVEL = getDefaultIndentation();
    let lastKeyIndent = 0;
    let insideInline = 0;
    const lines = par.text.split('\n');
    const newLines: string[] = [];

    lines.forEach((line) => {
        // Positive --> too many open square brackets
        // Negative --> too many close square brackets
        // Will be effective from next line
        const squareBracketsBalance =
            (line.match(/\[/g) || []).length - (line.match(/\]/g) || []).length;
        const curlyBracketsBalance =
            (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;

        const pre_squarebracketindent = squareBracketsBalance < 0 ? squareBracketsBalance : 0;
        //const pre_curlybracketindent = curlyBracketsBalance < 0 ? curlyBracketsBalance : 0;
        const post_bracketindent =
            squareBracketsBalance + curlyBracketsBalance * 2 - pre_squarebracketindent;

        lastKeyIndent += pre_squarebracketindent;

        const lineIndentation = line.indexOf(line.trim()) / INDENTATION_LEVEL;
        if (line.replaceAll(placeholder, '').trim().endsWith(':')) {
            lastKeyIndent = lineIndentation;
        }

        let formattedText = line;

        // Trim trailing whitespace
        formattedText = formattedText.trimEnd();

        // Remove spaces from empty lines
        if (formattedText.trim() === '') {
            formattedText = '';
        }

        // Fix indentation for YAML-like arrays under specific keys
        //  AugmentationSlots:
        //    - Type: WEAPON_GEM
        //      Amount: 0to1
        //      MaxAmount: 3
        else if (
            (formattedText.match(/^\s*-\s/) && !formattedText.match(/^\s*-\s\w+\s*:(?![^\s])/)) ||
            insideInline !== 0
        ) {
            if (lineIndentation !== lastKeyIndent) {
                formattedText =
                    generateIndent(lastKeyIndent * INDENTATION_LEVEL) + formattedText.trim();
            }
        }

        lastKeyIndent += post_bracketindent;
        insideInline += squareBracketsBalance + curlyBracketsBalance;

        newLines.push(formattedText);
    });

    return newLines.join('\n');
}
