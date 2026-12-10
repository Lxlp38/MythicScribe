import * as fs from 'fs';
import * as path from 'path';

import {
    formatEnums,
    attributeSpecialValues,
    versionEnumPaths,
    versionlessEnumPaths,
} from '../../src/core/datasets/enumSources';
import {
    COMPOSED_ENUMS_FOLDER,
    datasetName,
    META_DATASETS,
} from '../../src/core/datasets/publishedDatasets';
import { readBundledCopy } from './publishedDatasets';

interface enumInfo {
    id: string;
    path: string | null;
    type: string;
}

enum EnumType {
    Static = 'Static',
    Volatile = 'Volatile',
    Composed = 'Composed',
    /** Built in code to a format: `boolean`, `color`, `rgbcolor`. */
    Format = 'Format',
    /** An attribute's special value, such as `conditions`: no Enum of values. */
    SpecialValue = 'SpecialValue',
}

/** The types of Enum that no Dataset holds, so they have no path. */
const builtInCode: string[] = [EnumType.Format, EnumType.SpecialValue];

export function generateEnumList() {
    console.log('Generating enum list...');
    const enums: enumInfo[] = [];
    const datasets = readBundledCopy();
    const latestVersion = datasets.list<string>(META_DATASETS.minecraftVersions)[0];
    iterateOverEnum(enums, versionlessEnumPaths(datasets), EnumType.Static);
    iterateOverEnum(
        enums,
        versionEnumPaths(datasets, latestVersion).map(datasetName),
        EnumType.Volatile
    );
    iterateOverEnum(enums, datasets.pathsIn(COMPOSED_ENUMS_FOLDER), EnumType.Composed);
    iterateOverEnum(enums, Object.values(formatEnums), EnumType.Format);
    iterateOverEnum(enums, Object.keys(attributeSpecialValues), EnumType.SpecialValue);

    const outputPath = path.join(__dirname, '../../generated/enumList/enumList');
    const outputPath_md = outputPath + '.md';
    const outputPath_json = outputPath + '.json';
    const outputPath_txt = outputPath + '.txt';

    const mdFileContent = enums
        .map(
            (value) =>
                `# \`${value.id}\`\n### Path: \`${builtInCode.includes(value.type) ? 'null' : value.path}\`\n### Type: \`${value.type}\``
        )
        .join('\n\n');

    fs.mkdirSync(path.dirname(outputPath_md), { recursive: true });
    fs.writeFileSync(outputPath_md, mdFileContent, 'utf8');
    fs.writeFileSync(outputPath_json, JSON.stringify(enums, null, 2), 'utf8');
    fs.writeFileSync(outputPath_txt, enums.map((value) => value.id).join('\n'), 'utf8');

    console.log(`Generated a list containing ${enums.length} enums.`);
}

function iterateOverEnum(list: enumInfo[], source: string[], type: string) {
    source.forEach((item) => {
        let identifier = item.split('/').pop();
        identifier = identifier ? identifier.split('.')[0] : item;
        list.push({
            id: identifier.toLowerCase(),
            path: builtInCode.includes(type) ? null : item,
            type: type,
        });
    });
}
