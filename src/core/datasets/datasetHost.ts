/**
 * What the core asks of the place it runs in to read, download and keep the Datasets. The core
 * does not depend on VS Code (docs/adr/0001-the-core-does-not-depend-on-vs-code.md): the extension
 * gives it VS Code's file system and storage, in `src/common/datasets/extensionDatasetHost.ts`.
 */

/** The files the core reads and writes, named by URI strings. */
export interface CoreFileSystem {
    /** The text of a file: none when there is no file there. It throws when it cannot read one. */
    readFile(uri: string): Promise<string | undefined>;
    /** Writes the text to a file, in place of the one there. */
    writeFile(uri: string, text: string): Promise<void>;
    /** Makes a folder, and the folders it is in: nothing when it is there. */
    createDirectory(uri: string): Promise<void>;
    /** Moves a file to another name, in place of the file there. */
    rename(from: string, to: string): Promise<void>;
    /** Deletes a file, or a folder and all it holds: nothing when it is not there. */
    delete(uri: string): Promise<void>;
    /** The names of what a folder holds: none when the folder is not there. */
    readDirectory(uri: string): Promise<string[]>;
    /** When a file last changed, in milliseconds since 1970: none when it is not there. */
    modified(uri: string): Promise<number | undefined>;
}

/** Values kept from one run to the next, as VS Code's `globalState` keeps them. */
interface KeptValues {
    get<T>(key: string): T | undefined;
    update(key: string, value: unknown): PromiseLike<void>;
}

/** Where the Datasets come from, and where the downloaded ones are kept. */
export interface DatasetHost {
    /** The folder that holds the Bundled copy. */
    bundledFolder: string;
    /**
     * The folder of the Downloaded copy, which also holds the stored copies of the Custom datasets
     * of links and what earlier versions stored. Every window and workspace shares it.
     */
    storageFolder: string;
    /** The values kept from one run to the next, such as the ETag of the last download. */
    kept: KeptValues;
    /** In Test mode, only the Bundled copy is used. */
    testMode: boolean;
    /** Where the extension runs: on the desktop, or in the browser (VS Code for the Web). */
    runtime: 'desktop' | 'web';
    files: CoreFileSystem;
    /** Downloads the Published datasets, and the Custom datasets of links. */
    fetch: typeof fetch;
}
