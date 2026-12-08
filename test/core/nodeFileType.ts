import { convertSchema } from '../../src/common/datasets/schemaConversion';
import type { SchemaDataset } from '../../src/common/datasets/types/Schema';
import type { NodeFileType } from '../../src/common/mythicnodes/readNodes';
import type { registryKey } from '../../src/common/objectInfos';

const description = '';

/** A file type with only the Schema given: `Skills` holds mechanic lines. */
export function nodeFileType(registry: registryKey, data: SchemaDataset = {}): NodeFileType {
    return {
        key: registry,
        registry,
        schema: convertSchema(registry, data, {
            getSchema: () => ({}),
            getEnum: () => undefined,
            getMobVariables: () => ({}),
        }),
        lineKeys: (lines) => (lines === 'mechanic' ? ['Skills'] : []),
    };
}

/** Mobs that name mobs in `Mount` and `Template`. */
export const mobType = nodeFileType('mob', {
    Mount: { type: 'enum', enum: 'mob', description },
    Template: { type: 'csv', of: 'mob', description },
    Skills: { type: 'list', description },
});
