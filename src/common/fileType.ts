/**
 * What a document is: a MythicMobs file or not, and its file type and Schema. Providers
 * register once and ask here on each call. See "File type" in `GLOSSARY.md`.
 */
import * as vscode from 'vscode';
import { getFileSchema, getLineKeys, getTriggerTypes } from '@common/datasets/schemaDatasets';
import type { LineObjectType } from '@common/datasets/types/Schema';
import { type FileType, getFileRegex } from '@common/fileTypes';
import { isRegistryKey, Schema, registryKey } from '@common/objectInfos';
import { ConfigProvider } from '@common/providers/configProvider';

export interface FileTypeInfo {
    key: string;
    schema?: Schema;
    /** The registry of its nodes, if its files are scanned for them. */
    registry?: registryKey;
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
                    registry: isRegistryKey(key) ? key : undefined,
                    lineKeys: (lines: LineObjectType) => getLineKeys(name, lines),
                    triggerTypes: getTriggerTypes(name),
                },
            ];
        })
    );
    known.clear();
}
ConfigProvider.registry.fileRegex.registerCallback('configChange', () => known.clear());
ConfigProvider.registry.generic.registerCallback('configChange', () => known.clear());

/** `null` for a MythicMobs file with no file type, `undefined` outside MythicMobs. */
function lookUp(uri: vscode.Uri): FileTypeInfo | null | undefined {
    const id = uri.toString();
    if (known.has(id)) {
        return known.get(id);
    }
    const regex = ConfigProvider.registry.fileRegex;
    const found = findFileType(uri.fsPath, {
        mythicMobs: regex.get('MythicMobs'),
        alwaysEnabled: ConfigProvider.registry.generic.get('alwaysEnabled'),
        // A file type that the setting lacks, as it is newer than the extension, has the data's.
        types: Object.fromEntries(
            Object.entries(fileTypes).map(([key, fileType]) => [
                key,
                regex.get(fileType.title) ?? getFileRegex(fileType),
            ])
        ),
    });
    const info = found && (found.type ? fileTypeInfos[found.type] : null);
    known.set(id, info);
    return info;
}

/** Whether a document is a MythicMobs file, with a file type or not. */
export function isMythicFile(uri: vscode.Uri): boolean {
    return lookUp(uri) !== undefined;
}

/** The file type of a document, if it is a MythicMobs file that has one. */
export function getFileType(uri: vscode.Uri): FileTypeInfo | undefined {
    return lookUp(uri) ?? undefined;
}

/** The file type of a document whose Nodes are read: one whose type is a kind of Node. */
export function getNodeFileType(
    uri: vscode.Uri
): (FileTypeInfo & { registry: registryKey }) | undefined {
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
