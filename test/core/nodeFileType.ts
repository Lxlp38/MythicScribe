import { convertSchema } from '../../src/core/datasets/schemaConversion';
import type { SchemaDataset } from '../../src/core/datasets/types/Schema';
import type { NodeFileType } from '../../src/core/mythicnodes/readNodes';
import type { NodeKind } from '../../src/core/fileType';

const description = '';

/** A file type with only the Schema given: `Skills` holds mechanic lines. */
export function nodeFileType(registry: NodeKind, data: SchemaDataset = {}): NodeFileType {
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
    Template: { type: 'csv', of: 'mob', template: true, description },
    Skills: { type: 'list', description },
});
