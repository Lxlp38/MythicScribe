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
