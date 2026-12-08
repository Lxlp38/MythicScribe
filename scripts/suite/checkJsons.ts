import * as fs from 'fs';
import * as path from 'path';

import Ajv2020, { type ErrorObject } from 'ajv/dist/2020';

import shape from '../../datasets-v3.shape.json';
import {
    DATASET_SHAPE_FILE,
    PUBLISHED_DATASETS_FILE,
    SCHEMAS_FOLDER,
} from '../../src/common/datasets/publishedDatasets';
import type { SchemaDataset, SchemaOption } from '../../src/common/datasets/types/Schema';
import { readBundledCopy, readBundledCopyFile } from './publishedDatasets';

/** How many of the places that do not fit the Dataset shape its error names. */
const SHOWN_SHAPE_ERRORS = 5;

const fitsShape = new Ajv2020({ allErrors: true }).compile(shape);

/** The Datasets that versions up to 1.7.8 download, which stay as they are. */
const oldDataDir = path.join(__dirname, '../..', 'data');

type Score = {
    valid: number;
    invalid: number;
};

function checkJsons(dir: string, score: Score) {
    const files = fs.readdirSync(dir);

    files.forEach((file) => {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);

        if (stat.isDirectory()) {
            checkJsons(filePath, score);
        } else if (file.endsWith('.json')) {
            try {
                JSON.parse(fs.readFileSync(filePath, 'utf-8'));
                score.valid++;
            } catch (err) {
                console.error(`❌ Error in ${filePath}:`, err);
                score.invalid++;
            }
        }
    });
}

/**
 * Where an Alias in a Schema clashes: with a key or another Alias of its section, or set on
 * the name that the user chooses.
 */
export function aliasErrors(data: SchemaDataset, at = ''): string[] {
    const errors: string[] = [];
    const taken = new Set(Object.keys(data));
    for (const [key, option] of Object.entries(data)) {
        const where = at ? `${at}.${key}` : key;
        for (const alias of option.aliases ?? []) {
            if (key === '<name>') {
                errors.push(`${where}: a name that the user chooses has no Aliases`);
            } else if (taken.has(alias)) {
                errors.push(`${where}: its Alias ${alias} is already a key or an Alias here`);
            }
            taken.add(alias);
        }
        errors.push(...sectionErrors(option, where));
    }
    return errors;
}

/** The clashes in the sections below an option: its keys, and those of its parts. */
function sectionErrors(option: SchemaOption, where: string): string[] {
    return [
        ...(option.keys ? aliasErrors(option.keys, where) : []),
        ...(option.parts ?? []).flatMap((part, index) => sectionErrors(part, `${where}[${index}]`)),
    ];
}

/** A place in the Published datasets that does not fit the Dataset shape, and why. */
function describeShapeError({ instancePath, message, params }: ErrorObject): string {
    const field = 'additionalProperty' in params ? `: ${params.additionalProperty}` : '';
    return `${instancePath || '/'} ${message}${field}`;
}

/**
 * Fails when the Published datasets do not fit `datasets-v3.shape.json`: MythicChecker changed the
 * Dataset shape, and this repo has not taken the new one yet, or the Bundled copy is older than the
 * shape.
 */
export function checkDatasetShape(published: unknown): void {
    if (fitsShape(published)) {
        return;
    }
    const errors = (fitsShape.errors ?? []).map(describeShapeError);
    const more = errors.length - SHOWN_SHAPE_ERRORS;
    throw new Error(
        [
            `The Published datasets do not fit ${DATASET_SHAPE_FILE}: MythicChecker changed the Dataset shape.`,
            ...errors.slice(0, SHOWN_SHAPE_ERRORS),
            ...(more > 0 ? [`and ${more} more`] : []),
            'Run `pixi run shape` in MythicChecker, then `pnpm run scripts` here.',
            `If ${PUBLISHED_DATASETS_FILE} is older than the shape, run \`pnpm run data\` first for the newest one.`,
        ].join('\n')
    );
}

/**
 * Warns of each Schema of the Bundled copy whose Aliases clash. It fails nothing: MythicChecker
 * makes the Schemas, so a clash is fixed there, and the published data cannot wait for it.
 */
function warnOfSchemaAliases() {
    const datasets = readBundledCopy();
    for (const schema of datasets.pathsIn(SCHEMAS_FOLDER)) {
        const errors = aliasErrors(datasets.object<SchemaDataset>(schema));
        if (errors.length > 0) {
            console.warn(
                `⚠️ Aliases that clash in ${schema} of ${PUBLISHED_DATASETS_FILE}, for MythicChecker to fix:\n${errors.join('\n')}`
            );
        }
    }
}

export function checkJsonFiles() {
    console.log(`Checking the JSON files in ${oldDataDir}`);
    const score = {
        valid: 0,
        invalid: 0,
    };
    checkJsons(oldDataDir, score);
    console.log(`Checking ${PUBLISHED_DATASETS_FILE} against ${DATASET_SHAPE_FILE}`);
    checkDatasetShape(readBundledCopyFile());
    warnOfSchemaAliases();

    console.log(`Summary: ${score.valid} valid JSON files, ${score.invalid} invalid JSON files.`);
    if (score.invalid > 0) {
        console.error('❌ Please fix the invalid JSON files listed above.');
        throw new Error('Invalid JSON files found.');
    } else {
        console.log('✅ All JSON files are valid!');
    }

    return score;
}
