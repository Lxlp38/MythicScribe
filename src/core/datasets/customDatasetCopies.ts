import { getLogger } from '../log';
import { deleteLeftoverParts, inFolder, writeWhole } from './datasetCopies';
import { type DatasetHost } from './datasetHost';

/** What reading a Custom dataset at a URL asks of the host: it downloads it and stores a copy. */
export type UrlDatasetReading = Pick<DatasetHost, 'files' | 'fetch' | 'storageFolder' | 'runtime'>;

/** The folder of the storage that holds the stored copies, one file for each URL. */
const COPIES_FOLDER = 'customDatasets';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A stored copy that no load has used for this long is deleted. */
const UNUSED_LIFETIME_MS = 30 * DAY_MS;

/** A stored copy: the text of a URL that could be read, with the ETag it came with. */
interface StoredCopy {
    url: string;
    etag?: string;
    text: string;
}

/** A part of a text that a reader could not read, such as a Dataset at a path, and why. */
export interface UnreadPart {
    part: string;
    error: unknown;
}

/** What a reader made of a text, and the parts it could not read: none when it read it whole. */
export interface ReadText<T> {
    content: T;
    unread: UnreadPart[];
}

/**
 * What `read` makes of the text at a URL. The last text it read whole is the URL's stored copy,
 * with its ETag, in the storage that every window shares. Off the web, the download asks for the
 * text only if it changed since: `304` reads the stored copy. When the download fails, or `read`
 * cannot read what it brings, or only in part, the stored copy is read instead, and a warning
 * names the URL. With no stored copy, it throws, or gives what `read` read of a part-read text.
 */
export async function readUrlDataset<T>(
    host: UrlDatasetReading,
    url: string,
    read: (text: string) => ReadText<T>
): Promise<ReadText<T>> {
    const name = await copyName(url);
    const stored = await readStoredCopy(host, name, url);
    let downloaded: Downloaded<T>;
    try {
        downloaded = await download(host, name, url, stored, read);
    } catch (error) {
        if (!stored) {
            throw error;
        }
        getLogger().warn(
            `Couldn't read the custom dataset ${url} (${String(error)}): the stored copy is used`,
            { silent: true }
        );
        return readStored(host, name, stored, read);
    }
    if ('unchanged' in downloaded) {
        getLogger().debug('The custom dataset has not changed:', url);
        return readStored(host, name, downloaded.unchanged, read);
    }
    return downloaded.read;
}

/** What a download read, or the stored copy, when the host answered `304` to its ETag. */
type Downloaded<T> = { read: ReadText<T> } | { unchanged: StoredCopy };

/**
 * Downloads the text at a URL, reads it, and stores it as the URL's copy once it read it whole.
 * A text read in part throws when there is a stored copy to read instead.
 */
async function download<T>(
    host: UrlDatasetReading,
    name: string,
    url: string,
    stored: StoredCopy | undefined,
    read: (text: string) => ReadText<T>
): Promise<Downloaded<T>> {
    const response = await host.fetch(url, { headers: conditionalHeaders(host, stored) });
    if (response.status === 304 && stored) {
        return { unchanged: stored };
    }
    if (!response.ok) {
        throw new Error(`The link answered ${response.status} ${response.statusText}`);
    }
    const text = await response.text();
    const content = read(text);
    if (content.unread.length > 0) {
        if (stored) {
            const unread = content.unread.map(({ part, error }) => `${part}: ${String(error)}`);
            throw new Error(`Some of it cannot be read: ${unread.join('; ')}`);
        }
        return { read: content };
    }
    const etag = response.headers.get('ETag') ?? undefined;
    await storeCopy(host, name, { url, etag, text });
    return { read: content };
}

/**
 * Reads the stored copy, and marks it used: its file's time is when a load last used it. It is
 * written again at most once a day.
 */
async function readStored<T>(
    host: UrlDatasetReading,
    name: string,
    stored: StoredCopy,
    read: (text: string) => ReadText<T>
): Promise<ReadText<T>> {
    const content = read(stored.text);
    const modified = await host.files
        .modified(inFolder(copiesFolder(host), name))
        .catch(() => undefined);
    if (modified === undefined || modified < Date.now() - DAY_MS) {
        await storeCopy(host, name, stored);
    }
    return content;
}

/**
 * Deletes the stored copies that no load has used for 30 days, and the parts that a crash left.
 * Not the copies that this window's Custom datasets do not name: every window and workspace
 * shares the storage, and the others may still need them.
 */
export async function deleteUnusedCopies(host: UrlDatasetReading): Promise<void> {
    const { files } = host;
    const folder = copiesFolder(host);
    const before = Date.now() - UNUSED_LIFETIME_MS;
    const deleteIfUnused = async (copy: string) => {
        const modified = await files.modified(copy);
        if (modified !== undefined && modified < before) {
            getLogger().debug('Deleting a stored copy that no load used for 30 days:', copy);
            await files.delete(copy);
        }
    };
    try {
        const names = await files.readDirectory(folder);
        await Promise.all([
            deleteLeftoverParts(files, folder, ''),
            ...names
                .filter((name) => name.endsWith('.json'))
                .map((name) => deleteIfUnused(inFolder(folder, name))),
        ]);
    } catch (error) {
        getLogger().error(error, "Couldn't delete the unused copies of Custom datasets", {
            silent: true,
        });
    }
}

/** Asks for the text only if it changed since the stored copy came. */
function conditionalHeaders(
    host: UrlDatasetReading,
    stored: StoredCopy | undefined
): Record<string, string> {
    // In the browser, a host can refuse the preflight request that If-None-Match causes, as GitHub
    // does for the Published datasets; the browser's own cache does the same work.
    if (host.runtime === 'web' || !stored?.etag) {
        return {};
    }
    return { 'If-None-Match': stored.etag };
}

function copiesFolder(host: UrlDatasetReading): string {
    return inFolder(host.storageFolder, COPIES_FOLDER);
}

/** The name of a URL's stored copy: the SHA-256 of the URL, which any URL makes a file name of. */
async function copyName(url: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'));
    return `${hex.join('')}.json`;
}

/** The stored copy of a URL: none when there is none, or it cannot be read. */
async function readStoredCopy(
    host: UrlDatasetReading,
    name: string,
    url: string
): Promise<StoredCopy | undefined> {
    try {
        const text = await host.files.readFile(inFolder(copiesFolder(host), name));
        if (text === undefined) {
            return undefined;
        }
        const copy = JSON.parse(text) as Partial<StoredCopy>;
        if (copy.url !== url || typeof copy.text !== 'string') {
            throw new Error('It is not a stored copy of this URL');
        }
        return { url, etag: copy.etag, text: copy.text };
    } catch (error) {
        getLogger().error(error, `Couldn't read the stored copy of ${url}`, { silent: true });
        return undefined;
    }
}

/** Writes a URL's copy whole. When it cannot, the warning says so, and the reading goes on. */
async function storeCopy(host: UrlDatasetReading, name: string, copy: StoredCopy): Promise<void> {
    try {
        await writeWhole(host.files, copiesFolder(host), name, JSON.stringify(copy));
    } catch (error) {
        getLogger().warn(`Couldn't store a copy of ${copy.url} (${String(error)})`, {
            silent: true,
        });
    }
}
