import { getLogger } from '../log';

/** A file on a host, and a copy of it elsewhere to ask when that host fails. */
export interface HostedFile {
    url: string;
    fallbackUrl: string;
}

/** The answer to a request, and the URL that gave it. */
export interface FetchedFile {
    response: Response;
    url: string;
}

/** The host itself failed: too many requests, a server error, or no answer at all. */
function hostFailed(response: Response): boolean {
    return response.status === 429 || (response.status >= 500 && response.status <= 599);
}

/**
 * Asks for the file at its URL. When that host fails (429, a 5xx, or no answer), it logs why and
 * asks once at the fallback URL, with none of `init`'s headers, as they were meant for the first
 * host, and revalidating the browser's cache, as the fallback's copy can be older. Any other answer,
 * 304 and 404 included, is the caller's to read. It rejects, naming the fallback URL, when the
 * fallback gives no answer.
 */
export async function fetchWithFallback(
    fetcher: typeof fetch,
    file: HostedFile,
    init: RequestInit = {}
): Promise<FetchedFile> {
    try {
        const response = await fetcher(file.url, init);
        if (!hostFailed(response)) {
            return { response, url: file.url };
        }
        getLogger().error(
            new Error(`${file.url} answered ${response.status} ${response.statusText}`),
            `Couldn't download ${file.url}: asking ${file.fallbackUrl}`,
            { silent: true }
        );
    } catch (error) {
        getLogger().error(error, `Couldn't download ${file.url}: asking ${file.fallbackUrl}`, {
            silent: true,
        });
    }
    try {
        const response = await fetcher(file.fallbackUrl, { cache: 'no-cache' });
        return { response, url: file.fallbackUrl };
    } catch (error) {
        throw new Error(`${file.fallbackUrl} gave no answer: ${String(error)}`, { cause: error });
    }
}
