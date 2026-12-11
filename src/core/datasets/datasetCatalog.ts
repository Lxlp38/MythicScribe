/**
 * The Dataset catalog: the public list of Custom datasets and Bundles that others publish and
 * host, one `catalog.json` in MythicScribe/Dataset-Catalog
 * (docs/adr/0003-the-dataset-catalog-links-to-custom-datasets-its-publishers-host.md). Its rules
 * are that repo's `catalog.schema.json`; its CI checks them, but does not stop a change to `main`
 * that breaks them, so an entry that breaks them is left out here, not the whole catalog.
 */
import { getLogger } from '../log';
import { fetchWithFallback } from './fetchWithFallback';

export const DATASET_CATALOG_URL =
    'https://raw.githubusercontent.com/MythicScribe/Dataset-Catalog/main/catalog.json';

/** jsDelivr's copy of the catalog, up to 12 hours behind raw's. */
export const DATASET_CATALOG_FALLBACK_URL =
    'https://cdn.jsdelivr.net/gh/MythicScribe/Dataset-Catalog@main/catalog.json';

/** An entry of the catalog, as the extension lists it. Its `maintainers` are the catalog's own. */
export interface CatalogEntry {
    /** `publisher/name`. */
    id: string;
    name: string;
    description: string;
    plugins: string[];
    /** Any text: an SPDX id, or NOASSERTION. */
    license: string;
    homepage?: string;
    /** The Custom dataset or Bundle, an https URL, which the setting adds as source `Link`. */
    url: string;
}

/**
 * Asks raw for the catalog, or jsDelivr when raw fails. It rejects when neither gives a catalog
 * that can be read.
 */
export async function downloadDatasetCatalog(fetcher: typeof fetch): Promise<CatalogEntry[]> {
    const { response, url } = await fetchWithFallback(fetcher, {
        url: DATASET_CATALOG_URL,
        fallbackUrl: DATASET_CATALOG_FALLBACK_URL,
    });
    if (!response.ok) {
        throw new Error(`${url} answered ${response.status} ${response.statusText}`);
    }
    return parseDatasetCatalog(await response.text());
}

/**
 * The entries of a catalog's text, a JSON list. It throws when the text is no list; an entry that
 * breaks the catalog's rules is logged and left out.
 */
export function parseDatasetCatalog(text: string): CatalogEntry[] {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) {
        throw new Error('The Dataset catalog is not a list');
    }
    return parsed.flatMap((entry: unknown, index) => {
        const read = catalogEntryOf(entry);
        if (!read) {
            getLogger().warn(`Entry ${index} of the Dataset catalog breaks its rules: left out`, {
                silent: true,
            });
            return [];
        }
        return [read];
    });
}

function catalogEntryOf(entry: unknown): CatalogEntry | undefined {
    if (typeof entry !== 'object' || entry === null) {
        return undefined;
    }
    const { id, name, description, plugins, license, homepage, url } = entry as Record<
        string,
        unknown
    >;
    if (
        !isText(id) ||
        !isText(name) ||
        !isText(description) ||
        !isText(license) ||
        !isHttpsUrl(url) ||
        !Array.isArray(plugins) ||
        plugins.length === 0 ||
        !plugins.every(isText) ||
        (homepage !== undefined && !isText(homepage))
    ) {
        return undefined;
    }
    return {
        id,
        name,
        description,
        plugins,
        license,
        ...(homepage === undefined ? {} : { homepage }),
        url,
    };
}

function isText(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0;
}

function isHttpsUrl(value: unknown): value is string {
    if (typeof value !== 'string') {
        return false;
    }
    try {
        return new URL(value).protocol === 'https:';
    } catch {
        return false;
    }
}
