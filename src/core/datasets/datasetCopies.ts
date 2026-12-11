import { URI, Utils } from 'vscode-uri';

import { getLogger } from '../log';
import { getSettings } from '../settings';
import { type CoreFileSystem, type DatasetHost } from './datasetHost';
import {
    parsePublishedDatasets,
    type PublishedDatasets,
    PUBLISHED_DATASETS_FALLBACK_URL,
    PUBLISHED_DATASETS_FILE,
    PUBLISHED_DATASETS_URL,
} from './publishedDatasets';
import { fetchWithFallback } from './fetchWithFallback';

/** The ETag and the build number of the Published datasets that GitHub sent last. */
const LAST_SENT = 'publishedDatasetsLastSent';

interface LastSent {
    etag: string;
    build: number;
}

/** With the setting GitHub, out of Test mode: Test mode runs on the file in the folder. */
function usesDownloads(host: DatasetHost): boolean {
    return !host.testMode && getSettings().datasetSource() === 'GitHub';
}

/** The URI of a file in a folder. */
export function inFolder(folder: string, name: string): string {
    return Utils.joinPath(URI.parse(folder), name).toString();
}

function downloadedCopyUri(host: DatasetHost): string {
    return inFolder(host.storageFolder, PUBLISHED_DATASETS_FILE);
}

/**
 * The Published datasets to load: the Bundled copy, or, when the extension downloads, the
 * Downloaded copy if its build number is higher. A copy that cannot be read counts as missing.
 */
export async function readPublishedDatasets(
    host: DatasetHost
): Promise<PublishedDatasets | undefined> {
    const bundled = readCopy(host.files, inFolder(host.bundledFolder, PUBLISHED_DATASETS_FILE));
    if (!usesDownloads(host)) {
        return bundled;
    }
    const downloaded = readCopy(host.files, downloadedCopyUri(host), { mayBeMissing: true });
    const copies = await Promise.all([bundled, downloaded]);
    return copies.reduce((higher, copy) =>
        copy && (!higher || copy.build > higher.build) ? copy : higher
    );
}

async function readCopy(
    files: CoreFileSystem,
    uri: string,
    { mayBeMissing = false } = {}
): Promise<PublishedDatasets | undefined> {
    try {
        const text = await files.readFile(uri);
        if (text === undefined && mayBeMissing) {
            getLogger().debug('There are no Published datasets at', uri);
            return undefined;
        }
        if (text === undefined) {
            throw new Error(`There is no file at ${uri}`);
        }
        return parsePublishedDatasets(text);
    } catch (error) {
        getLogger().error(error, `Couldn't read the Datasets of ${uri}`);
        return undefined;
    }
}

/**
 * Asks GitHub for Published datasets newer than those of this build, or jsDelivr when GitHub
 * fails, and makes them the Downloaded copy. It is true when it got some. When anything fails, the
 * earlier copy stays, and the logs say why.
 */
export async function downloadNewerDatasets(
    host: DatasetHost,
    buildInUse: number | undefined
): Promise<boolean> {
    if (!usesDownloads(host)) {
        return false;
    }
    try {
        const { response, url } = await fetchWithFallback(
            host.fetch,
            { url: PUBLISHED_DATASETS_URL, fallbackUrl: PUBLISHED_DATASETS_FALLBACK_URL },
            { headers: conditionalHeaders(host, buildInUse) }
        );
        if (response.status === 304) {
            getLogger().debug('The Published datasets on GitHub have not changed');
            return false;
        }
        if (!response.ok) {
            throw new Error(`${url} answered ${response.status} ${response.statusText}`);
        }
        const text = await response.text();
        const { build } = parsePublishedDatasets(text);
        const newer = buildInUse === undefined || build > buildInUse;
        if (newer) {
            await writeDownloadedCopy(host, text);
        }
        // The ETag of the fallback means nothing to raw: only raw's is kept.
        const etag = response.headers.get('ETag');
        if (etag && url === PUBLISHED_DATASETS_URL) {
            await host.kept.update(LAST_SENT, { etag, build } satisfies LastSent);
        }
        return newer;
    } catch (error) {
        getLogger().error(
            error,
            `Couldn't download the Published datasets of ${PUBLISHED_DATASETS_URL}: the earlier ones stay`,
            { silent: true }
        );
        return false;
    }
}

/**
 * Asks for the file only if it changed since GitHub sent it last, when that file was no newer
 * than the data in use: GitHub then answers 304, with no data.
 */
function conditionalHeaders(
    host: DatasetHost,
    buildInUse: number | undefined
): Record<string, string> {
    const last = host.kept.get<LastSent>(LAST_SENT);
    const noNewer = last !== undefined && buildInUse !== undefined && last.build <= buildInUse;
    return ifNoneMatch(host, noNewer ? last.etag : undefined);
}

/**
 * Asks for a file only if its ETag is no longer this one: off the web, `If-None-Match`. In the
 * browser, a host can refuse the preflight request that it causes, as GitHub does; the browser's
 * own cache does the same work.
 */
export function ifNoneMatch(
    host: Pick<DatasetHost, 'runtime'>,
    etag: string | undefined
): Record<string, string> {
    if (host.runtime === 'web' || !etag) {
        return {};
    }
    return { 'If-None-Match': etag };
}

/** The name of a file being written: its own name and a dot, then its time and a random text. */
const PART_SUFFIX = '.part';

/** A part older than this was left by a crash: no window still writes it. */
const PART_LIFETIME_MS = 60 * 60 * 1000;

function writeDownloadedCopy(host: DatasetHost, text: string): Promise<void> {
    return writeWhole(host.files, host.storageFolder, PUBLISHED_DATASETS_FILE, text);
}

/**
 * Writes a file of a folder under another name, then moves it into place: several windows can
 * download at once, and none reads half a file. {@link deleteLeftoverParts} deletes the parts
 * that a crash left.
 */
export async function writeWhole(
    files: CoreFileSystem,
    folder: string,
    name: string,
    text: string
): Promise<void> {
    await files.createDirectory(folder);
    const part = inFolder(
        folder,
        `${name}.${Date.now()}-${Math.random().toString(36).slice(2)}${PART_SUFFIX}`
    );
    await files.writeFile(part, text);
    try {
        await files.rename(part, inFolder(folder, name));
    } catch (error) {
        await files.delete(part).catch(() => undefined);
        throw error;
    }
}

/** The stored commit hashes of earlier versions: of the folder `data-v2`, then of `data`. */
const EARLIER_KEYS = [
    'latestDataV2CommitHash',
    'savedDataV2CommitHash',
    'latestCommitHash',
    'savedCommitHash',
];

/**
 * Deletes what is left in the storage: what earlier versions stored to download Datasets file by
 * file, and the downloads that a crash left half written.
 */
export async function deleteLeftoverStorage(host: DatasetHost): Promise<void> {
    const { files, kept, storageFolder } = host;
    await Promise.all([
        deleteLeftoverParts(files, storageFolder, `${PUBLISHED_DATASETS_FILE}.`),
        ...EARLIER_KEYS.filter((key) => kept.get(key) !== undefined).map((key) =>
            kept.update(key, undefined)
        ),
        files.delete(inFolder(storageFolder, 'extensionDatasetsClonedStorage')),
    ]);
}

/**
 * Deletes the parts that {@link writeWhole} left in a folder, of the files whose names start with
 * `prefix`, when a crash stopped it. A part that another window moves into place meanwhile is no
 * longer there: that is no error.
 */
export async function deleteLeftoverParts(
    files: CoreFileSystem,
    folder: string,
    prefix: string
): Promise<void> {
    const names = await files.readDirectory(folder);
    const before = Date.now() - PART_LIFETIME_MS;
    const deleteIfLeft = async (part: string) => {
        const modified = await files.modified(part);
        if (modified !== undefined && modified < before) {
            await files.delete(part);
        }
    };
    await Promise.all(
        names
            .filter((name) => name.startsWith(prefix) && name.endsWith(PART_SUFFIX))
            .map((name) => deleteIfLeft(inFolder(folder, name)))
    );
}
