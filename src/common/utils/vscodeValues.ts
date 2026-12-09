/**
 * Turns the core's values into `vscode` ones, and back: its LSP ranges and positions, its URI
 * strings and its completions. The extension converts here where it hands a core result to VS
 * Code, or a document's URI to the core, as `fileTypeOf` does to ask the file type of a document.
 * Both count positions in UTF-16 code units, so nothing shifts.
 */
import {
    type CompletionItem,
    InsertTextFormat,
    type MarkupContent,
    MarkupKind,
    type Position,
    type Range,
} from 'vscode-languageserver-types';
import * as vscode from 'vscode';
import { type FileTypeInfo, getFileType } from '@core/fileType';

export function toVsPosition({ line, character }: Position): vscode.Position {
    return new vscode.Position(line, character);
}

export function toVsRange({ start, end }: Range): vscode.Range {
    return new vscode.Range(toVsPosition(start), toVsPosition(end));
}

/** The core's range of a `vscode` one. */
export function fromVsRange({ start, end }: vscode.Range): Range {
    return {
        start: { line: start.line, character: start.character },
        end: { line: end.line, character: end.character },
    };
}

export function toVsUri(uri: string): vscode.Uri {
    return vscode.Uri.parse(uri);
}

/** The URI of a document as the core names it. */
export function fromVsUri(uri: vscode.Uri): string {
    return uri.toString();
}

/** The file type of a document, if it is a MythicMobs file that has one. */
export function fileTypeOf(document: vscode.TextDocument): FileTypeInfo | undefined {
    return getFileType(fromVsUri(document.uri));
}

/** The columns of one indent in the active editor, as the core takes an indent: 2 with none. */
export function editorIndent(): number {
    return vscode.window.activeTextEditor
        ? (vscode.window.activeTextEditor.options.indentSize as number)
        : 2;
}

const vsCompletionItems = new WeakMap<CompletionItem, vscode.CompletionItem>();

/**
 * The `vscode` completion of a core completion, made once for each: the Mechanics' completions
 * are made when the Datasets load, and every request offers them again. It converts the fields
 * that the core sets, and keeps the command as the core gives it.
 */
export function toVsCompletionItem(item: CompletionItem): vscode.CompletionItem {
    let converted = vsCompletionItems.get(item);
    if (!converted) {
        converted = convertCompletionItem(item);
        vsCompletionItems.set(item, converted);
    }
    return converted;
}

function convertCompletionItem(item: CompletionItem): vscode.CompletionItem {
    const { label, labelDetails, kind, documentation, insertText } = item;
    const converted = new vscode.CompletionItem(
        labelDetails ? { label, ...labelDetails } : label,
        // VS Code numbers the kinds from 0 and LSP from 1, in the same order.
        kind === undefined ? undefined : kind - 1
    );
    converted.detail = item.detail;
    converted.sortText = item.sortText;
    if (documentation !== undefined) {
        converted.documentation =
            typeof documentation === 'string' ? documentation : toVsDocumentation(documentation);
    }
    // The core's edits are `TextEdit`s: the range that the item replaces, and its text.
    const edit = item.textEdit && 'range' in item.textEdit ? item.textEdit : undefined;
    const text = edit?.newText ?? insertText;
    if (text !== undefined) {
        converted.insertText =
            item.insertTextFormat === InsertTextFormat.Snippet
                ? new vscode.SnippetString(text)
                : text;
    }
    if (edit) {
        converted.range = toVsRange(edit.range);
    }
    converted.command = item.command;
    return converted;
}

/**
 * The documentation of a completion. Its Markdown is neither trusted nor HTML, as hovers' is, so
 * the Datasets' text runs no command links.
 */
function toVsDocumentation({ kind, value }: MarkupContent): string | vscode.MarkdownString {
    return kind === MarkupKind.Markdown ? new vscode.MarkdownString(value) : value;
}
