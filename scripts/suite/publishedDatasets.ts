import * as fs from 'fs';
import * as path from 'path';

import {
    BuiltInDatasets,
    parsePublishedDatasets,
    PUBLISHED_DATASETS_FILE,
    PUBLISHED_DATASETS_URL,
} from '../../src/common/datasets/publishedDatasets';
import { messageOf } from '../messageOf';

/** The Bundled copy: the file at the root of the checkout, which the `.vsix` packs. */
const bundledCopy = path.join(__dirname, '../..', PUBLISHED_DATASETS_FILE);

/** What `read` makes of the text of the Bundled copy, or an error that says how to get it. */
function fromBundledCopy<T>(read: (text: string) => T): T {
    try {
        return read(fs.readFileSync(bundledCopy, 'utf8'));
    } catch (error) {
        throw new Error(
            `Cannot read ${bundledCopy}: ${messageOf(error)}. Run \`pnpm run data\` to download it.`
        );
    }
}

/** The Datasets of the Bundled copy, for the scripts that write `package.json` and the enum list. */
export function readBundledCopy(): BuiltInDatasets {
    return fromBundledCopy((text) => new BuiltInDatasets(parsePublishedDatasets(text).datasets));
}

/** The whole Bundled copy, as its JSON says, for the check of its Dataset shape. */
export function readBundledCopyFile(): unknown {
    return fromBundledCopy((text): unknown => JSON.parse(text));
}

/**
 * Downloads the newest Published datasets in place of the Bundled copy. It fails, saying why, when
 * the download fails or `parsePublishedDatasets` refuses it: the earlier file then stays.
 */
export async function downloadPublishedDatasets(): Promise<void> {
    console.log(`Downloading ${PUBLISHED_DATASETS_URL}`);
    let text: string;
    try {
        const response = await fetch(PUBLISHED_DATASETS_URL);
        if (!response.ok) {
            throw new Error(`the server answered ${response.status} ${response.statusText}`);
        }
        text = await response.text();
    } catch (error) {
        throw new Error(`Cannot download ${PUBLISHED_DATASETS_URL}: ${messageOf(error)}`);
    }
    let build: number;
    try {
        build = parsePublishedDatasets(text).build;
    } catch (error) {
        throw new Error(
            `The download of ${PUBLISHED_DATASETS_URL} is unusable: ${messageOf(error)}`
        );
    }
    // Written whole under another name first, so that a failed write leaves the earlier file.
    const part = `${bundledCopy}.part`;
    fs.writeFileSync(part, text);
    fs.renameSync(part, bundledCopy);
    console.log(`Wrote build ${build} of the Published datasets to ${bundledCopy}`);
}

/** Downloads the Published datasets when the checkout has none. */
export async function ensurePublishedDatasets(): Promise<void> {
    if (fs.existsSync(bundledCopy)) {
        console.log(`Using ${bundledCopy}: run \`pnpm run data\` for the newest one`);
        return;
    }
    await downloadPublishedDatasets();
}
