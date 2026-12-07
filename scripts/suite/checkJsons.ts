import * as fs from 'fs';
import * as path from 'path';

import type { SchemaDataset, SchemaOption } from '../../src/common/datasets/types/Schema';

const dataDirs = ['data-v2', 'data'].map((folder) => path.join(__dirname, '../..', folder));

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
                const content = fs.readFileSync(filePath, 'utf-8');
                const data = JSON.parse(content);
                const schemaErrors = isSchemaFile(filePath) ? aliasErrors(data) : [];
                if (schemaErrors.length > 0) {
                    throw new Error(schemaErrors.join('\n'));
                }
                //console.log(`✅ ${filePath} is valid.`);
                score.valid++;
            } catch (err) {
                console.error(`❌ Error in ${filePath}:`, err);
                score.invalid++;
            }
        }
    });
}

const schemasDir = path.join(__dirname, '../../data-v2/schemas');

function isSchemaFile(filePath: string): boolean {
    return !path.relative(schemasDir, filePath).startsWith('..');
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

export function checkJsonFiles() {
    console.log('Checking JSON files in data directories:', dataDirs.join(', '));
    const score = {
        valid: 0,
        invalid: 0,
    };
    dataDirs.forEach((dir) => checkJsons(dir, score));

    console.log(`Summary: ${score.valid} valid JSON files, ${score.invalid} invalid JSON files.`);
    if (score.invalid > 0) {
        console.error('❌ Please fix the invalid JSON files listed above.');
        throw new Error('Invalid JSON files found.');
    } else {
        console.log('✅ All JSON files are valid!');
    }

    return score;
}
