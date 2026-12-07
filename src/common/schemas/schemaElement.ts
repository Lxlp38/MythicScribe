/**
 * The one search of the Schema. It reads plain text, and answers two questions with
 * the same walk from the top of the text down:
 * - what is here: the Schema element of a key, or of the list a line is an element of
 *   (hover, values, Links, the formatter);
 * - what can go here: the options of a new line (completion).
 */
import type * as vscode from 'vscode';

import { isWholeFile } from '../datasets/schemaDatasets';
import {
    getKeySchema,
    Schema,
    SchemaContext,
    SchemaElement,
    SchemaElementSpecialKeys,
    SchemaElementTypes,
} from '../objectInfos';
import { isPluginEnabled } from '../providers/configProvider';
import { isCommentRow, rowsOf } from '../textPlaces';

export interface SearchOptions {
    /**
     * Whether the top-level keys are options of the Schema too, not names that the user
     * chose. By default, whether the Schema is that of a whole file.
     */
    wholeFile?: boolean;
    /**
     * The document that the text is of. What a Schema takes from where it is asked, such as
     * the variables of a mob, is read from this text.
     */
    uri?: vscode.Uri;
}

/** One key of a text, and its Schema element. */
export interface SchemaKey {
    name: string;
    line: number;
    /** Where the text of its line starts: the key, or the dash of a list entry before it. */
    indent: number;
    /** Where the name starts and ends on its line. */
    start: number;
    end: number;
    element?: SchemaElement;
    /** False if completion hides it: it, or an option above it, is of a plugin that is off. */
    offered: boolean;
}

/** What is on a line. */
export interface SchemaHere {
    /** The key of the line. None on a line that is an element of a list. */
    key?: SchemaKey;
    /** The element of the key, or of the list that the line is an element of. */
    element?: SchemaElement;
    offered: boolean;
    /** Where the value starts on the line: after the colon of the key, or after the dash. */
    valueStart: number;
}

/** What can go on a new line, and where it starts. */
export type SchemaOptions = { column: number } & (
    | { kind: 'options'; options: Schema }
    | { kind: 'list'; element: SchemaElement }
    | { kind: 'map'; element: SchemaElement }
);

// --- Line rules ---

interface YamlLine {
    indent: number;
    /** The column of the dash of a list entry. */
    dash?: number;
    /** Where the text after the dash starts. */
    content: number;
    key?: { name: string; start: number; end: number };
}

const KEY = /^(?:([^\s#:'"{}[\],]+)|"([^"]*)"|'([^']*)'):(?=\s|$)/;

/** A key, also after the dash of a list entry, or nothing if the line holds no YAML. */
function readLine(text: string): YamlLine | undefined {
    const indent = text.length - text.trimStart().length;
    const rest = text.substring(indent);
    if (rest === '' || isCommentRow(text)) {
        return undefined;
    }
    const dash = rest.match(/^-(?:\s+|$)/);
    const content = indent + (dash ? dash[0].length : 0);
    const match = text.substring(content).match(KEY);
    const name = match ? (match[1] ?? match[2] ?? match[3]) : undefined;
    return {
        indent,
        dash: dash ? indent : undefined,
        content,
        key:
            match && name !== undefined
                ? { name, start: content, end: content + match[0].length - 1 }
                : undefined,
    };
}

/** The key of a line, also after the dash of a list entry: where its name starts and ends. */
export function keyOfLine(line: string): { name: string; start: number; end: number } | undefined {
    return readLine(line)?.key;
}

// --- The plugin rule ---

/** Whether completion offers an option: not if it is of a plugin that is off. */
function isOffered(element: SchemaElement | undefined): boolean {
    return !element || isPluginEnabled(element.plugin);
}

/** The options of a Schema that completion offers: of an option, not its Aliases. */
export function offeredOptions(schema: Schema): Schema {
    return Object.fromEntries(
        Object.entries(schema).filter(([, element]) => isOffered(element) && !element.aliasOf)
    ) as Schema;
}

// --- The walk ---

type Scope =
    /** The top-level keys of a file: names, whose options are those of the Schema. */
    | { kind: 'names'; schema: Schema }
    | { kind: 'options'; schema: () => Schema }
    | { kind: 'list'; element: SchemaElement }
    | { kind: 'map'; element: SchemaElement };

interface Frame {
    /** Where its text starts: the key, or the dash of a list entry. */
    column: number;
    entry: boolean;
    element?: SchemaElement;
    /** What goes below it. */
    scope?: Scope;
    /** Where what goes below it starts, if not one indent to the right of it. */
    childColumn?: number;
    offered: boolean;
    context: SchemaContext;
}

const INDENT = 2;

function rootFrame(schema: Schema, options: SearchOptions, text: string): Frame {
    const wholeFile = options.wholeFile ?? isWholeFile(schema);
    return {
        column: -1,
        entry: false,
        scope: wholeFile ? { kind: 'options', schema: () => schema } : { kind: 'names', schema },
        childColumn: 0,
        offered: true,
        context: options.uri ? { document: { uri: options.uri, text } } : {},
    };
}

/** The element of a name in a Schema. Asking never changes the Schema. */
function lookup(schema: Schema, name: string): SchemaElement | undefined {
    if (Object.hasOwn(schema, name)) {
        return schema[name];
    }
    const arrayKey = schema[SchemaElementSpecialKeys.ARRAYKEY];
    const value = arrayKey?.possibleKeyValues().get(name);
    if (arrayKey && value) {
        return { ...arrayKey, description: value.description || '' };
    }
    return schema[SchemaElementSpecialKeys.WILDKEY];
}

function scopeBelow(element: SchemaElement | undefined, context: SchemaContext): Scope | undefined {
    switch (element?.type) {
        case SchemaElementTypes.KEY: {
            const keys = element.keys;
            let schema: Schema | undefined;
            return { kind: 'options', schema: () => (schema ??= getKeySchema(keys, context)) };
        }
        case SchemaElementTypes.LIST:
            return { kind: 'list', element };
        case SchemaElementTypes.KEY_LIST:
            return { kind: 'map', element };
        default:
            return undefined;
    }
}

function keyFrame(parent: Frame, name: string, column: number): Frame {
    const scope = parent.scope;
    if (scope?.kind === 'names') {
        const context = { ...parent.context, node: name };
        return {
            column,
            entry: false,
            scope: { kind: 'options', schema: () => scope.schema },
            offered: parent.offered,
            context,
        };
    }
    const element = scope?.kind === 'options' ? lookup(scope.schema(), name) : undefined;
    return {
        column,
        entry: false,
        element,
        scope: scopeBelow(element, parent.context),
        offered: parent.offered && isOffered(element),
        context: parent.context,
    };
}

function entryFrame(parent: Frame, column: number, content: number): Frame {
    const list = parent.scope?.kind === 'list' ? parent.scope.element : undefined;
    const keys = list?.type === SchemaElementTypes.LIST ? list.keys : undefined;
    let schema: Schema | undefined;
    return {
        column,
        entry: true,
        element: list,
        scope: keys
            ? { kind: 'options', schema: () => (schema ??= getKeySchema(keys, parent.context)) }
            : undefined,
        childColumn: content,
        offered: parent.offered,
        context: parent.context,
    };
}

/** Walks the lines, and calls `visit` on each line with the frames it ends with. */
function walk(
    lines: string[],
    root: Frame,
    until: number,
    visit?: (line: number, read: YamlLine, stack: Frame[]) => void
): Frame[] {
    const stack = [root];
    const top = () => stack[stack.length - 1];
    for (let i = 0; i < until && i < lines.length; i++) {
        const read = readLine(lines[i]);
        if (!read) {
            continue;
        }
        if (read.dash !== undefined) {
            // A dash in the column of a key is an element of the list of that key.
            while (top().column > read.dash || (top().column === read.dash && top().entry)) {
                stack.pop();
            }
            stack.push(entryFrame(top(), read.dash, read.content));
        } else if (read.key) {
            while (top().column >= read.indent) {
                stack.pop();
            }
        } else {
            continue;
        }
        if (read.key) {
            stack.push(keyFrame(top(), read.key.name, read.key.start));
        }
        visit?.(i, read, stack);
    }
    return stack;
}

function toSchemaKey(line: number, read: YamlLine, frame: Frame): SchemaKey {
    return {
        name: read.key!.name,
        line,
        indent: read.indent,
        start: read.key!.start,
        end: read.key!.end,
        element: frame.element,
        offered: frame.offered,
    };
}

// --- The questions ---

/** What is on a line: its key, or the list that it is an element of. */
export function findElement(
    text: string,
    line: number,
    schema: Schema,
    options: SearchOptions = {}
): SchemaHere | undefined {
    let found: SchemaHere | undefined;
    walk(rowsOf(text), rootFrame(schema, options, text), line + 1, (at, read, stack) => {
        if (at !== line) {
            return;
        }
        const frame = stack[stack.length - 1];
        found = read.key
            ? {
                  key: toSchemaKey(at, read, frame),
                  element: frame.element,
                  offered: frame.offered,
                  valueStart: read.key.end + 1,
              }
            : { element: frame.element, offered: frame.offered, valueStart: read.content };
    });
    return found;
}

/** Each key of a text, with its element. */
export function findKeys(text: string, schema: Schema, options: SearchOptions = {}): SchemaKey[] {
    const keys: SchemaKey[] = [];
    walk(rowsOf(text), rootFrame(schema, options, text), Infinity, (at, read, stack) => {
        if (read.key) {
            keys.push(toSchemaKey(at, read, stack[stack.length - 1]));
        }
    });
    return keys;
}

/**
 * What can go on a new line that starts at `column`, below the lines before it. The options
 * of a plugin that is off are left out.
 */
export function findOptions(
    text: string,
    line: number,
    column: number,
    schema: Schema,
    options: SearchOptions & { indent?: number } = {}
): SchemaOptions | undefined {
    const stack = walk(rowsOf(text), rootFrame(schema, options, text), line);
    // The deepest key in a column before or at the new line. An entry of a list holds
    // the line only if it is to the right of the dash.
    let top = stack.length - 1;
    while (stack[top].column > column || (stack[top].entry && stack[top].column >= column)) {
        top--;
    }
    // Below a section with maxDepth, only its own options can go.
    const limit = stack.findIndex(
        ({ element }) => element?.type === SchemaElementTypes.KEY && element.maxDepth
    );
    if (limit !== -1 && limit < top) {
        top = limit;
    }
    const frame = stack[top];
    if (!frame.offered) {
        return undefined;
    }
    const indent = options.indent ?? INDENT;
    // Below a key with no options, its siblings can go.
    const [holder, at] = frame.scope
        ? [frame, frame.childColumn ?? frame.column + indent]
        : [stack[top - 1], frame.column];
    const scope = holder?.scope;
    switch (scope?.kind) {
        case 'options':
            return { kind: 'options', options: offeredOptions(scope.schema()), column: at };
        case 'list':
            // A new dash goes in the column of the dashes before it, or of the key.
            return {
                kind: 'list',
                element: scope.element,
                column: frame.entry ? frame.column : holder.column,
            };
        case 'map':
            return { kind: 'map', element: scope.element, column: at };
        default:
            return undefined;
    }
}
