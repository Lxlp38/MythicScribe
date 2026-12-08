import * as vscode from 'vscode';

import { ConfigProvider } from '../providers/configProvider';
import { getLogger } from '../providers/loggerProvider';
import {
    parsePublishedDatasets,
    type PublishedDatasets,
    PUBLISHED_DATASETS_FILE,
    PUBLISHED_DATASETS_URL,
} from './publishedDatasets';

/** The ETag and the build number of the Published datasets that GitHub sent last. */
const LAST_SENT = 'publishedDatasetsLastSent';

interface LastSent {
    etag: string;
    build: number;
}

/** With the setting GitHub, out of Test mode: Test mode runs on the file in the folder. */
function usesDownloads(context: vscode.ExtensionContext): boolean {
    return (
        context.extensionMode !== vscode.ExtensionMode.Test &&
        ConfigProvider.registry.generic.get('datasetSource') === 'GitHub'
    );
}

function isFileNotFound(error: unknown): boolean {
    return error instanceof vscode.FileSystemError && error.code === 'FileNotFound';
}

/** Rethrows the error, unless it says that the file is not there. */
function unlessFileNotFound(error: unknown): undefined {
    if (!isFileNotFound(error)) {
        throw error;
    }
    return undefined;
}

function downloadedCopyUri(context: vscode.ExtensionContext): vscode.Uri {
    return vscode.Uri.joinPath(context.globalStorageUri, PUBLISHED_DATASETS_FILE);
}

/**
 * The Published datasets to load: the Bundled copy, or, when the extension downloads, the
 * Downloaded copy if its build number is higher. A copy that cannot be read counts as missing.
 */
export async function readPublishedDatasets(
    context: vscode.ExtensionContext
): Promise<PublishedDatasets | undefined> {
    const bundled = readCopy(vscode.Uri.joinPath(context.extensionUri, PUBLISHED_DATASETS_FILE));
    if (!usesDownloads(context)) {
        return bundled;
    }
    const downloaded = readCopy(downloadedCopyUri(context), { mayBeMissing: true });
    const copies = await Promise.all([bundled, downloaded]);
    return copies.reduce((higher, copy) =>
        copy && (!higher || copy.build > higher.build) ? copy : higher
    );
}

async function readCopy(
    uri: vscode.Uri,
    { mayBeMissing = false } = {}
): Promise<PublishedDatasets | undefined> {
    try {
        return parsePublishedDatasets(
            new TextDecoder().decode(await vscode.workspace.fs.readFile(uri))
        );
    } catch (error) {
        if (mayBeMissing && isFileNotFound(error)) {
            getLogger().debug('There are no Published datasets at', uri.toString());
        } else {
            getLogger().error(error, `Couldn't read the Datasets of ${uri.toString()}`);
        }
        return undefined;
    }
}

/**
 * Asks GitHub for Published datasets newer than those of this build, and makes them the
 * Downloaded copy. It is true when it got some. When anything fails, the earlier copy stays,
 * and the logs say why.
 */
export async function downloadNewerDatasets(
    context: vscode.ExtensionContext,
    buildInUse: number | undefined
): Promise<boolean> {
    if (!usesDownloads(context)) {
        return false;
    }
    try {
        const response = await fetch(PUBLISHED_DATASETS_URL, {
            headers: conditionalHeaders(context, buildInUse),
        });
        if (response.status === 304) {
            getLogger().debug('The Published datasets on GitHub have not changed');
            return false;
        }
        if (!response.ok) {
            throw new Error(`GitHub answered ${response.status} ${response.statusText}`);
        }
        const text = await response.text();
        const { build } = parsePublishedDatasets(text);
        const newer = buildInUse === undefined || build > buildInUse;
        if (newer) {
            await writeDownloadedCopy(context, text);
        }
        const etag = response.headers.get('ETag');
        if (etag) {
            await context.globalState.update(LAST_SENT, { etag, build } satisfies LastSent);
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
    context: vscode.ExtensionContext,
    buildInUse: number | undefined
): Record<string, string> {
    // In the browser, GitHub refuses the preflight request that If-None-Match causes; the
    // browser's own cache does the same work.
    if (process.env.RUNTIME_ENV === 'web') {
        return {};
    }
    const last = context.globalState.get<LastSent>(LAST_SENT);
    if (!last || buildInUse === undefined || last.build > buildInUse) {
        return {};
    }
    return { 'If-None-Match': last.etag };
}

/** The name of a download being written: these, around its time and a random text. */
const PART_PREFIX = `${PUBLISHED_DATASETS_FILE}.`;
const PART_SUFFIX = '.part';

/** A part older than this was left by a crash: no window still writes it. */
const PART_LIFETIME_MS = 60 * 60 * 1000;

/**
 * Writes the file under another name, then moves it into place: several windows can download
 * at once, and none reads half a file.
 */
async function writeDownloadedCopy(context: vscode.ExtensionContext, text: string): Promise<void> {
    await vscode.workspace.fs.createDirectory(context.globalStorageUri);
    const part = vscode.Uri.joinPath(
        context.globalStorageUri,
        `${PART_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}${PART_SUFFIX}`
    );
    await vscode.workspace.fs.writeFile(part, new TextEncoder().encode(text));
    try {
        await vscode.workspace.fs.rename(part, downloadedCopyUri(context), { overwrite: true });
    } catch (error) {
        await Promise.resolve(vscode.workspace.fs.delete(part)).catch(() => undefined);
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
export async function deleteLeftoverStorage(context: vscode.ExtensionContext): Promise<void> {
    const cloned = vscode.Uri.joinPath(context.globalStorageUri, 'extensionDatasetsClonedStorage');
    await Promise.all([
        deleteLeftoverParts(context),
        ...EARLIER_KEYS.filter((key) => context.globalState.get(key) !== undefined).map((key) =>
            context.globalState.update(key, undefined)
        ),
        Promise.resolve(vscode.workspace.fs.delete(cloned, { recursive: true })).catch(
            unlessFileNotFound
        ),
    ]);
}

/** A part that another window moves into place meanwhile is no longer there: that is no error. */
async function deleteLeftoverParts(context: vscode.ExtensionContext): Promise<void> {
    const storage = context.globalStorageUri;
    const entries =
        (await Promise.resolve(vscode.workspace.fs.readDirectory(storage)).catch(
            unlessFileNotFound
        )) ?? [];
    const before = Date.now() - PART_LIFETIME_MS;
    const deleteIfLeft = async (part: vscode.Uri) => {
        if ((await vscode.workspace.fs.stat(part)).mtime < before) {
            await vscode.workspace.fs.delete(part);
        }
    };
    await Promise.all(
        entries
            .filter(([name]) => name.startsWith(PART_PREFIX) && name.endsWith(PART_SUFFIX))
            .map(([name]) =>
                deleteIfLeft(vscode.Uri.joinPath(storage, name)).catch(unlessFileNotFound)
            )
    );
}
