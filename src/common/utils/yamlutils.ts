import * as vscode from 'vscode';

const yamlKeyRegex = /^(?<indent>\s*)(?<key>[^#:\s]+):/;
function getYamlRegexInfo(match: RegExpMatchArray): { indent: string; key: string } {
    return {
        indent: match.groups!.indent,
        key: match.groups!.key,
    };
}

export type YamlKey = {
    key: string;
    line: number;
    indent: number;
};
/**
 * Retrieves the parent keys of a YAML document at a given position.
 *
 * @param document - The text document containing the YAML content.
 * @param position - The position within the document to retrieve parent keys for.
 * @param getLineKey - Optional flag to include the key of the current line if it is a key. Defaults to false.
 * @returns An array of parent keys as strings.
 */
export function getParentKeys(
    document: vscode.TextDocument,
    position: vscode.Position,
    getLineKey: boolean = false
): YamlKey[] {
    const keys: YamlKey[] = [];
    const lineIndex = position.line;

    let currentIndent = getIndentation(document.lineAt(lineIndex).text); // Get the indentation of the current line

    if (!isKey(document, lineIndex)) {
        currentIndent += 1;
    } else if (getLineKey) {
        keys.push({
            key: getKey(document, lineIndex),
            line: lineIndex,
            indent: currentIndent,
        });
    }

    for (let i = lineIndex; i >= 0; i--) {
        const line = document.lineAt(i).text;
        const match = line.match(yamlKeyRegex);
        if (match) {
            const matchInfo = getYamlRegexInfo(match);
            const lineIndent = matchInfo.indent.length; // Get the indentation of the line

            // If the line has a lower (less) indentation, it is a parent
            if (lineIndent < currentIndent) {
                keys.push({
                    key: matchInfo.key,
                    line: i,
                    indent: lineIndent,
                }); // Add the key without the colon
                currentIndent = lineIndent; // Update current indentation to this parent's level
            }
        }
    }
    return keys;
}

/**
 * Calculates the indentation level of a given line of text.
 *
 * @param line - The line of text to measure the indentation of.
 * @returns The number of leading whitespace characters in the line.
 */
export function getIndentation(line: string): number {
    return line.length - line.trimStart().length;
}

/**
 * Retrieves the default indentation size for the active text editor in Visual Studio Code.
 * If there is no active text editor, it defaults to 2 spaces.
 *
 * @returns {number} The number of spaces used for indentation.
 */
export function getDefaultIndentation(): number {
    return vscode.window.activeTextEditor
        ? (vscode.window.activeTextEditor.options.indentSize as number)
        : 2;
}

/**
 * Checks if a specified line in a given text document is empty or contains only whitespace.
 *
 * @param document - The text document to check.
 * @param lineIndex - The index of the line to check.
 * @returns `true` if the line is empty or contains only whitespace, otherwise `false`.
 */
export function isEmptyLine(document: vscode.TextDocument, lineIndex: number): boolean {
    return /^\s*$/.test(document.lineAt(lineIndex).text);
}

/** Whether the line of the document is a YAML key. */
function isKey(document: vscode.TextDocument, lineIndex: number): boolean {
    return yamlKeyRegex.test(document.lineAt(lineIndex).text);
}

/**
 * Extracts the key from a YAML document line.
 *
 * @param document - The text document containing the YAML content.
 * @param lineIndex - The index of the line from which to extract the key.
 * @returns The key as a string.
 */
function getKey(document: vscode.TextDocument, lineIndex: number): string {
    const line = document.lineAt(lineIndex).text.trim();
    return line.split(':')[0];
}

/**
 * Function to get the word before a given position in the document
 * @param document - The TextDocument of the YAML file
 * @param position - The position in the document
 * @returns The word before the given position
 */
export function getWordBeforePosition(
    document: vscode.TextDocument,
    position: vscode.Position
): string {
    // Get the text of the line up to the cursor position
    const lineText = document.lineAt(position.line).text.substring(0, position.character);
    // Split the line into words based on whitespace
    const words = lineText.trim().split(/\s+/);
    // Calculate the target index
    const targetIndex = words.length - 1;
    // Ensure the target index is valid
    if (targetIndex >= 0 && targetIndex < words.length) {
        return words[targetIndex];
    }
    // Return an empty string if the index is invalid
    return '';
}

/**
 * Extracts and parses a mechanic line from a given document at a specified line index.
 * The mechanic line is expected to follow a specific pattern and the function will
 * return a map containing the parsed components of the mechanic line.
 *
 * @param document - The text document containing the mechanic line.
 * @param lineIndex - The index of the line to be parsed in the document.
 * @returns A map containing the parsed components of the mechanic line:
 * - 'mechanic': The main mechanic.
 * - 'targeter': (Optional) The targeter associated with the mechanic.
 * - 'trigger': (Optional) The trigger associated with the mechanic.
 * - 'conditions': (Optional) The conditions associated with the mechanic.
 */
export function getMechanicLine(
    document: vscode.TextDocument,
    lineIndex: number
): Map<string, string> {
    const mechanicMap = new Map<string, string>();
    const line = document.lineAt(lineIndex).text.trim();
    const matches = line.match(/- (\S*)(\s+@\S*)?(\s+~\S*)?(\s+\?~?!?\S*)*/);
    if (matches) {
        const mechanic = matches[1];
        const targeter = matches[2];
        const trigger = matches[3];
        const conditions = matches[4];
        mechanicMap.set('mechanic', mechanic);
        if (targeter) {
            mechanicMap.set('targeter', targeter.trim());
        }
        if (trigger) {
            mechanicMap.set('trigger', trigger.trim());
        }
        if (conditions) {
            mechanicMap.set('conditions', conditions.trim());
        }
    }
    return mechanicMap;
}

export const PreviousSymbolRegexes = {
    nonspace: /([^\w\s:])[\w\s:]*$/,
    default: /([^\w:])[\w:]*$/,
    bracket: /[()\[\]{}][^()\[\]{}]*$/,
};

/**
 * Retrieves the previous non-word character before the current position in the document.
 *
 * @param document - The text document to analyze.
 * @param position - The position in the document to check from.
 * @returns The previous non-word character before the current position, or an empty string if none is found.
 */
export function previousSymbol(
    regex: RegExp,
    document: vscode.TextDocument,
    position: vscode.Position,
    depth: number = 0
): string {
    const line = document.lineAt(position.line).text;
    const text = line.substring(0, position.character);
    const matches = text.match(regex);
    if (matches) {
        return matches[1];
    }
    if (depth > 0 && position.line > 0) {
        if (line.trim() === '') {
            return previousSymbol(regex, document, position.translate(-1), depth);
        }
        const endOfPreviousLine = new vscode.Position(
            position.line - 1,
            document.lineAt(position.line - 1).text.length
        );
        return previousSymbol(regex, document, endOfPreviousLine, depth - 1);
    }
    return '';
}
