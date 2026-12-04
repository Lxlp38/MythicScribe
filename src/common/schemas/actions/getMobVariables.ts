import { MobMythicNode } from '@common/mythicnodes/MythicNode';
import { nodeStore } from '@common/mythicnodes/nodeStore';
import { Schema, SchemaElementTypes } from '@common/objectInfos';

/** The variables that a mob takes from its templates and does not set, as options. */
export function getMobVariables(mob?: string): Schema {
    if (!mob) {
        return {};
    }
    const mobNode = nodeStore.getNode('mob', mob);
    if (!(mobNode instanceof MobMythicNode)) {
        return {};
    }
    const variables = mobNode.missingVariables(nodeStore);

    const ret: Schema = {};
    variables.forEach((value) => {
        ret[value] = {
            type: SchemaElementTypes.STRING,
            description: `Variable for mob ${mob}`,
        };
    });
    return ret;
}
