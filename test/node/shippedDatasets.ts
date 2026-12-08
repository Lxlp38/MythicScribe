import * as fs from 'fs';
import * as path from 'path';

import * as vscode from 'vscode';

import {
    BuiltInDatasets,
    META_DATASETS,
    parsePublishedDatasets,
    PUBLISHED_DATASETS_FILE,
} from '../../src/common/datasets/publishedDatasets';
import { setFileTypes } from '../../src/common/fileType';
import { type FileType } from '../../src/common/fileTypes';

/**
 * The Published datasets that the extension ships: the Bundled copy of this checkout. CI runs the
 * tests on the newest one, so a test checks only what new data will not change.
 */
export function readShippedFile() {
    const root = vscode.extensions.getExtension('Lxlp.mythicscribe')!.extensionUri.fsPath;
    const text = fs.readFileSync(path.join(root, PUBLISHED_DATASETS_FILE), 'utf8');
    return parsePublishedDatasets(text);
}

/** The Datasets that the extension ships. */
export function shippedDatasets(): BuiltInDatasets {
    return new BuiltInDatasets(readShippedFile().datasets);
}

/** The file types that the extension ships. */
export function shippedFileTypes(): Record<string, FileType> {
    return shippedDatasets().object(META_DATASETS.fileTypes);
}

/**
 * Puts the file types that the extension ships in use. Each test file has its own copy of the
 * extension's code, whose file types come with the Datasets: a test file that loads none needs this.
 */
export function useShippedFileTypes(): void {
    setFileTypes(shippedFileTypes());
}
