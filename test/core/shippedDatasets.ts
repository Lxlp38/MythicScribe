import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import {
    addComposedEnums,
    type ComposedEnumFile,
    readComposedEnums,
} from '../../src/core/datasets/composedEnums';
import {
    BuiltInDatasets,
    META_DATASETS,
    parsePublishedDatasets,
    PUBLISHED_DATASETS_FILE,
} from '../../src/core/datasets/publishedDatasets';
import { getScribeEnumHandler } from '../../src/core/datasets/ScribeEnum';
import { builtInNamesOf, type NodeKind, setFileTypes } from '../../src/core/fileType';
import { type FileType } from '../../src/core/fileTypes';

/**
 * The root of this checkout: the folder of the extension. The tests run from `test/` under `tsx`,
 * and from `dist/` in VS Code, so it is the nearest folder up that holds a `package.json`.
 */
export function checkoutRoot(): string {
    let folder = __dirname;
    while (!fs.existsSync(path.join(folder, 'package.json'))) {
        const parent = path.dirname(folder);
        if (parent === folder) {
            throw new Error(`No package.json above ${__dirname}`);
        }
        folder = parent;
    }
    return folder;
}

/**
 * The Published datasets that the extension ships: the Bundled copy of this checkout. CI runs the
 * tests on the newest one, so a test checks only what new data will not change.
 */
export function readShippedFile() {
    const text = fs.readFileSync(path.join(checkoutRoot(), PUBLISHED_DATASETS_FILE), 'utf8');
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
 * Puts the file types that the extension ships in use. They come with the Datasets, and in the
 * VS Code test run each test file has its own copy of the extension's code: a test file that
 * loads no Datasets needs this.
 */
export function useShippedFileTypes(): void {
    setFileTypes(shippedFileTypes());
}

/**
 * The Enum of a kind's Built-in names, as the code finds it: through `builtInNamesOf`, so after
 * `useShippedFileTypes`. A test names that Enum through this, as the data can rename it.
 */
export function shippedBuiltInNames(kind: NodeKind): string {
    const names = builtInNamesOf(kind);
    assert.ok(names, `the shipped File type ${kind} has Built-in names`);
    return names;
}

let shippedComposedEnums: ComposedEnumFile[] | undefined;

/**
 * Call it in a suite: before each test, adds the Composed Enums that the extension ships to the
 * Enums in use, those it lacks, as an Enum draws from Nodes, and its words are Links, while the
 * Datasets in use say so; after the suite, empties the Enums.
 */
export function useShippedComposedEnums(): void {
    setup(() => {
        shippedComposedEnums ??= readComposedEnums(shippedDatasets());
        const handler = getScribeEnumHandler();
        addComposedEnums(
            handler,
            shippedComposedEnums.filter(({ name }) => !handler.getEnum(name))
        );
    });
    suiteTeardown(() => getScribeEnumHandler().emptyDatasets());
}

/**
 * A shipped File type with `nodes` and a folder, of a Plugin other than MythicMobs, with its key:
 * a test turns off its Plugin without turning off the mobs, whose Nodes it checks too.
 */
export function shippedNodeFileTypeOfOtherPlugin(): [
    kind: string,
    type: FileType & { folder: string },
] {
    const found = Object.entries(shippedFileTypes()).find(
        ([, type]) => type.nodes && type.plugin !== 'MythicMobs' && type.folder
    );
    assert.ok(
        found,
        'a shipped File type with nodes and a folder, of another Plugin than MythicMobs'
    );
    return found as [string, FileType & { folder: string }];
}
