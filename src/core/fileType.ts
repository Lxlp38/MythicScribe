/**
 * What a document is: a MythicMobs file or not, and its file type and Schema. Providers
 * register once and ask here on each call. See "File type" in `GLOSSARY.md`.
 */
import { URI } from 'vscode-uri';
import { getFileSchema, getLineKeys, getTriggerTypes } from '@core/datasets/schemaDatasets';
import type { LineObjectType } from '@core/datasets/types/Schema';
import { type FileType, getFileRegex } from '@core/fileTypes';
import type { Schema } from '@core/objectInfos';
import { getSettings, onSettingsChange } from '@core/settings';

/**
 * A kind of Node: the key of a File type whose top-level keys are Nodes (its `nodes`). Which
 * names are kinds is in the Datasets in use: check a name that comes in with `isNodeKind`.
 */
export type NodeKind = string;

export interface FileTypeInfo {
    key: string;
    schema?: Schema;
    /** The kind of its Nodes, if its top-level keys are Nodes. */
    registry?: NodeKind;
    /** The keys of its Schema that hold lines of an Object type, such as `Conditions`. */
    lineKeys(lines: LineObjectType): string[];
    /** The keys whose lines run on Triggers -> the types of those. */
    triggerTypes: Map<string, string[]>;
}

/** The file types of the Datasets in use, in the order of their list. */
let fileTypes: Record<string, FileType> = {};
/** Each file type, in the order of the list of file types. */
let fileTypeInfos: Record<string, FileTypeInfo> = {};

/** The file type of each document asked about, or `null` for a MythicMobs file with none. */
const known = new Map<string, FileTypeInfo | null | undefined>();

/** Puts the file types of a new set of Datasets in use. Its Schemas are in use already. */
export function setFileTypes(types: Record<string, FileType>): void {
    fileTypes = types;
    fileTypeInfos = Object.fromEntries(
        Object.entries(types).map(([key, fileType]) => {
            const name = fileType.schema ?? key;
            return [
                key,
                {
                    key,
                    schema: getFileSchema(key, fileType),
                    registry: fileType.nodes ? key : undefined,
                    lineKeys: (lines: LineObjectType) => getLineKeys(name, lines),
                    triggerTypes: getTriggerTypes(name),
                },
            ];
        })
    );
    known.clear();
}
onSettingsChange(() => known.clear());

/** Whether a name is a kind of Node in the Datasets in use: a File type with `nodes`. */
export function isNodeKind(name: string): boolean {
    return Object.hasOwn(fileTypes, name) && fileTypes[name].nodes === true;
}

/** The Enum of a kind's Built-in names: its File type's `builtInNames`, if it has one. */
export function builtInNamesOf(kind: NodeKind): string | undefined {
    return isNodeKind(kind) ? fileTypes[kind].builtInNames : undefined;
}

/** The kinds of Node of the Datasets in use, in the order of their list of File types. */
export function nodeKinds(): NodeKind[] {
    return Object.keys(fileTypes).filter(isNodeKind);
}

/** `null` for a MythicMobs file with no file type, `undefined` outside MythicMobs. */
function lookUp(uri: string): FileTypeInfo | null | undefined {
    if (known.has(uri)) {
        return known.get(uri);
    }
    const settings = getSettings();
    const found = findFileType(URI.parse(uri).fsPath, {
        mythicMobs: settings.fileRegex('MythicMobs'),
        alwaysEnabled: settings.alwaysEnabled(),
        // A file type that the setting lacks, as it is newer than the extension, has the data's.
        types: Object.fromEntries(
            Object.entries(fileTypes).map(([key, fileType]) => [
                key,
                settings.fileRegex(fileType.title) ?? getFileRegex(fileType),
            ])
        ),
    });
    const info = found && (found.type ? fileTypeInfos[found.type] : null);
    known.set(uri, info);
    return info;
}

/** Whether a document is a MythicMobs file, with a file type or not. */
export function isMythicFile(uri: string): boolean {
    return lookUp(uri) !== undefined;
}

/** The file type of a document, if it is a MythicMobs file that has one. */
export function getFileType(uri: string): FileTypeInfo | undefined {
    return lookUp(uri) ?? undefined;
}

/** The file type of a document whose Nodes are read: one whose type is a kind of Node. */
export function getNodeFileType(uri: string): (FileTypeInfo & { registry: NodeKind }) | undefined {
    const fileType = getFileType(uri);
    return fileType?.registry ? { ...fileType, registry: fileType.registry } : undefined;
}

/** The patterns that say where a MythicMobs file is, and which file type it has. */
export interface FilePatterns {
    /** The pattern of the MythicMobs folder. */
    mythicMobs?: string;
    /** Every file counts as a MythicMobs file. */
    alwaysEnabled?: boolean;
    /** Each file type -> its pattern, in the order of the list of file types. */
    types: Record<string, string | undefined>;
}

/** What a path is: `undefined` outside MythicMobs, else a MythicMobs file with at most one type. */
export type PathFileType = { type?: string } | undefined;

/**
 * The file type of a path: the one whose pattern matches earliest after the MythicMobs
 * folder. Folders before it do not count. See `GLOSSARY.md`.
 */
export function findFileType(path: string, patterns: FilePatterns): PathFileType {
    const from = startOfFiles(path, patterns);
    if (from === undefined) {
        return undefined;
    }
    let found: { type: string; index: number } | undefined;
    for (const [type, pattern] of Object.entries(patterns.types)) {
        const index = firstMatch(path, pattern, from);
        if (index !== undefined && (!found || index < found.index)) {
            found = { type, index };
        }
    }
    return { type: found?.type };
}

/** Where the files of MythicMobs start in a path: at the separator that ends its folder. */
function startOfFiles(path: string, { mythicMobs, alwaysEnabled }: FilePatterns) {
    const folders = mythicMobs ? [...path.matchAll(new RegExp(mythicMobs, 'g'))] : [];
    const folder = folders.at(-1);
    if (!folder) {
        return alwaysEnabled ? 0 : undefined;
    }
    const end = folder.index + folder[0].length;
    return /[\\/]$/.test(folder[0]) ? end - 1 : end;
}

/** Where a pattern first matches in a path, from an index on. */
function firstMatch(path: string, pattern: string | undefined, from: number) {
    if (!pattern) {
        return undefined;
    }
    const regex = new RegExp(pattern, 'g');
    regex.lastIndex = from;
    return regex.exec(path)?.index;
}
