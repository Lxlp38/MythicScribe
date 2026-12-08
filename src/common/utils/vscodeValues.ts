/**
 * Turns the core's values into `vscode` ones, and back: its LSP ranges and positions, and its
 * URI strings. The extension converts here where it hands a core result to VS Code, or a
 * document's URI to the core. Both count positions in UTF-16 code units, so nothing shifts.
 */
import type { Position, Range } from 'vscode-languageserver-types';
import * as vscode from 'vscode';

export function toVsPosition({ line, character }: Position): vscode.Position {
    return new vscode.Position(line, character);
}

export function toVsRange({ start, end }: Range): vscode.Range {
    return new vscode.Range(toVsPosition(start), toVsPosition(end));
}

export function toVsUri(uri: string): vscode.Uri {
    return vscode.Uri.parse(uri);
}

/** The URI of a document as the core names it. */
export function fromVsUri(uri: vscode.Uri): string {
    return uri.toString();
}
