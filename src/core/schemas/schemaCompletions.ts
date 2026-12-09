/**
 * What can be written under an Option: on a new row, the options, the dash of a list or the key
 * of a map that can go there; after a key or a dash, the values of its element. `schemaElement.ts`
 * says which element applies; one switch over its type gives the item of each option and the
 * values of each element, the parts of a tuple included.
 */
import {
    type CompletionItem,
    CompletionItemKind,
    InsertTextFormat,
    MarkupKind,
} from 'vscode-languageserver-types';

import { retriggerCompletionsCommand } from '../completionCommands';
import { getScribeEnumHandler } from '../datasets/ScribeEnum';
import {
    getKeySchema,
    type ListSchemaElement,
    type Schema,
    type SchemaElement,
    SchemaElementSpecialKeys,
    SchemaElementTypes,
    type SchemaKeys,
} from '../objectInfos';
import { rangesOf, rowAt, rowStart } from '../textPlaces';
import { findElement, findOptions, offeredOptions } from './schemaElement';

/**
 * The completions at an offset of a text, by its Schema: on a blank row, when asked or on a new
 * row (`\n`), what can go there; elsewhere, when asked, the values after the key or dash of the row.
 */
export function schemaCompletionsAt(
    text: string,
    offset: number,
    schema: Schema,
    trigger: string | undefined,
    place: { uri?: string; indent?: number } = {}
): CompletionItem[] | undefined {
    const row = rowAt(text, offset);
    const { line } = rangesOf(text)(offset, offset).start;
    if (row.trim() === '') {
        return trigger === undefined || trigger === '\n'
            ? newRowCompletions(text, line, row, schema, place)
            : undefined;
    }
    if (trigger !== undefined) {
        return undefined;
    }
    const before = row.substring(0, offset - rowStart(text, offset));
    return valueCompletions(text, line, { row, before, written: '' }, schema, place);
}

// --- A new row ---

function newRowCompletions(
    text: string,
    line: number,
    row: string,
    schema: Schema,
    { uri, indent = 2 }: { uri?: string; indent?: number }
): CompletionItem[] | undefined {
    const column = row.length - row.trimStart().length;
    const found = findOptions(text, line, column, schema, { indent, uri });
    if (!found) {
        return undefined;
    }
    const indentation = ' '.repeat(Math.max(0, found.column - column));
    switch (found.kind) {
        case 'list':
            return [snippet('-', CompletionItemKind.Snippet, `${indentation}- $0`, true)];
        case 'map':
            return [snippet('New Key', CompletionItemKind.Snippet, `${indentation}$1: $2`, true)];
        case 'options':
            return optionCompletions(found.options, indentation);
    }
}

/** An item of each option of a Schema: those of an `*ARRAY` key are the names of its Enum. */
function optionCompletions(schema: Schema, indentation: string): CompletionItem[] {
    const items: CompletionItem[] = [];
    for (const [key, element] of Object.entries(schema)) {
        if (key === SchemaElementSpecialKeys.WILDKEY) {
            const display = schema[SchemaElementSpecialKeys.WILDKEY]!.display;
            items.push(snippet(display, CompletionItemKind.File, `${indentation}$1:`, false));
            continue;
        }
        const options =
            key === SchemaElementSpecialKeys.ARRAYKEY
                ? [...element.possibleKeyValues!()].map(([name, value]) => ({
                      key: name,
                      element: { ...element, description: value.description || '' },
                  }))
                : [{ key, element }];
        for (const option of options) {
            const item = optionCompletion(option.key, option.element, indentation);
            if (option.element.default !== undefined) {
                // Markdown already, as in the hover.
                item.documentation = {
                    kind: MarkupKind.Markdown,
                    value: `Default ${option.element.default}`,
                };
            }
            items.push(item);
        }
    }
    return items;
}

/** The item of an option: its key, and what its type writes after it. */
function optionCompletion(
    key: string,
    element: SchemaElement,
    indentation: string
): CompletionItem {
    const [kind, after] = afterKey(element, indentation);
    const item = snippet(key, kind, `${indentation}${key}:${after}`, true);
    item.detail = element.description;
    return item;
}

/** The kind of the item of an option, and what it writes after the colon of its key. */
function afterKey(element: SchemaElement, indentation: string): [CompletionItemKind, string] {
    switch (element.type) {
        case SchemaElementTypes.BOOLEAN:
            return [CompletionItemKind.Property, ' ${1|true,false|}$0'];
        case SchemaElementTypes.ENUM:
            return [CompletionItemKind.Enum, ' $0'];
        case SchemaElementTypes.LIST:
            return [CompletionItemKind.Property, `\n${indentation}- $0`];
        case SchemaElementTypes.ENTRY_LIST:
            return [CompletionItemKind.Snippet, ' $0'];
        case SchemaElementTypes.KEY:
            return [CompletionItemKind.Property, `\n${indentation}  $0`];
        case SchemaElementTypes.KEY_LIST:
            return [CompletionItemKind.Property, `\n${indentation}  $1: $2$0`];
        default:
            return [CompletionItemKind.File, ' $0'];
    }
}

// --- Values ---

/** Where values are asked for: the row up to the cursor, and its written value. */
interface ValuePlace {
    /** The whole row. */
    row: string;
    /** The row up to the cursor. */
    before: string;
    /** The value written up to the cursor, after the key or the dash of the row. */
    written: string;
}

/** What an item of a value writes after it: the next part of a tuple asks for completions. */
interface Next {
    suffix: string;
    again: boolean;
}

const LAST: Next = { suffix: '', again: false };

function valueCompletions(
    text: string,
    line: number,
    place: ValuePlace,
    schema: Schema,
    { uri }: { uri?: string }
): CompletionItem[] | undefined {
    const found = findElement(text, line, schema, { uri });
    if (!found?.element || !found.offered) {
        return undefined;
    }
    const value = place.before.substring(found.valueStart);
    // After a key, the spaces before the value are not part of it.
    const written = found.key ? value.trim() : value;
    return valuesOf(found.element, { ...place, written }, LAST);
}

/** The values of an element at a place: one switch over its type. */
function valuesOf(
    element: SchemaElement,
    place: ValuePlace,
    next: Next
): CompletionItem[] | undefined {
    switch (element.type) {
        case SchemaElementTypes.BOOLEAN:
            return ['true', 'false'].map((value) =>
                valueItem(
                    value,
                    next.again ? CompletionItemKind.Operator : CompletionItemKind.EnumMember,
                    value,
                    next
                )
            );
        case SchemaElementTypes.ENUM:
            return element.dataset ? enumValues(element.dataset, '', next) : undefined;
        case SchemaElementTypes.CSV: {
            const items = element.dataset
                ? enumValues(element.dataset, '', next)
                : listedValues(element.values, '', next);
            // The values before the last comma are written already.
            const written = place.written
                .split(',')
                .slice(0, -1)
                .map((value) => value.trim().toLowerCase());
            return items?.filter(({ label }) => !written.includes(label.toLowerCase()));
        }
        case SchemaElementTypes.LIST:
            return listValues(element, place, next);
        case SchemaElementTypes.ENTRY_LIST:
            return partValues(element.entries, place);
        default:
            return listedValues(element.values, '', next);
    }
}

/** The values of the element of a list: the options of a section, or its values after the dash. */
function listValues(
    element: ListSchemaElement,
    place: ValuePlace,
    next: Next
): CompletionItem[] | undefined {
    if (element.keys) {
        return sectionOptions(element.keys);
    }
    if (element.dataset || element.values) {
        const space = spaceAfterDash(place);
        if (space === undefined) {
            return undefined;
        }
        if (!element.dataset) {
            return listedValues(element.values, space, next);
        }
        const items = enumValues(element.dataset, space, next);
        if (items && element.values) {
            const choice = element.values.map((value) => value.replace(/[|\\,]/g, '\\$&'));
            for (const item of items) {
                item.insertText = `${item.insertText} \${1|${choice.join(',')}|}`;
            }
        }
        return items;
    }
    return partValues(element.entries, place);
}

/**
 * What goes before a value after the dash of a list: a space if the cursor is just after the dash.
 * `undefined` if the cursor is not after a dash, or the row's element has a value already.
 */
function spaceAfterDash({ row, before }: ValuePlace): string | undefined {
    if (/^\s*-\s*\S+\s/.test(row) || before.match(/([^\w\s:])[\w\s:]*$/)?.[1] !== '-') {
        return undefined;
    }
    return before.endsWith('-') ? ' ' : '';
}

/** The options of the section that an element of a list is: each one's key and what follows. */
function sectionOptions(keys: SchemaKeys): CompletionItem[] {
    return Object.entries(offeredOptions(getKeySchema(keys)))
        .filter(([key]) => !key.startsWith('*'))
        .map(([key, child]) => {
            const after =
                child.type === SchemaElementTypes.KEY
                    ? ':\n  $0'
                    : child.type === SchemaElementTypes.LIST
                      ? ':\n- $0'
                      : ': $0';
            const item = snippet(key, CompletionItemKind.Property, key + after, true);
            item.detail = child.description;
            return item;
        });
}

/**
 * The values of the part of a tuple that the cursor is in: its words, separated by spaces, count
 * the parts written before it, and a group in braces is part of its word. Each part but the last
 * writes a space after its value and asks for the next.
 */
function partValues(
    parts: SchemaElement[] | undefined,
    place: ValuePlace
): CompletionItem[] | undefined {
    if (!parts?.length) {
        return undefined;
    }
    const index = place.written
        // Each `{` up to its next `}` goes. A `{` with no `}` after it keeps the rest of the
        // row, so the match never fails and the row is read once.
        .replace(/\{[^}]*\}?/g, (braces) => (braces.endsWith('}') ? '' : braces))
        .trimStart()
        .split(' ')
        .filter((word) => word !== '').length;
    const part = parts[index];
    const hasNext = parts.length > index + 1;
    return part && valuesOf(part, place, hasNext ? { suffix: ' ', again: true } : LAST);
}

/** The values of an Enum, each with its description. */
function enumValues(enumName: string, prefix: string, next: Next): CompletionItem[] | undefined {
    const dataset = getScribeEnumHandler().getEnum(enumName);
    if (!dataset) {
        return undefined;
    }
    return [...dataset.getDataset()].map(([value, { description }]) => {
        const kind = next.again ? CompletionItemKind.EnumMember : CompletionItemKind.Enum;
        const item = valueItem(value, kind, prefix + value, next);
        item.detail = description;
        return item;
    });
}

/** The values that an element lists, in their order. */
function listedValues(
    values: string[] | undefined,
    prefix: string,
    next: Next
): CompletionItem[] | undefined {
    return values?.map((value, index) => ({
        ...valueItem(value, CompletionItemKind.EnumMember, prefix + value, next),
        sortText: index.toString().padStart(4, '0'),
    }));
}

function valueItem(
    label: string,
    kind: CompletionItemKind,
    text: string,
    next: Next
): CompletionItem {
    return snippet(label, kind, text + next.suffix, next.again);
}

// --- Items ---

/** An item that writes a snippet, and asks for completions again after it if `again`. */
function snippet(
    label: string,
    kind: CompletionItemKind,
    insertText: string,
    again: boolean
): CompletionItem {
    return {
        label,
        kind,
        insertText,
        insertTextFormat: InsertTextFormat.Snippet,
        ...(again ? { command: retriggerCompletionsCommand } : {}),
    };
}
