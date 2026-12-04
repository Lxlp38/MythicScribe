import { MythicNodeHandler, MobMythicNode } from '@common/mythicnodes/MythicNode';
import { Schema, SchemaElementTypes } from '@common/objectInfos';

/** The variables that a mob takes from its templates and does not set, as options. */
export function getMobVariables(mob?: string): Schema {
    if (!mob) {
        return {};
    }
    const mobNode = MythicNodeHandler.registry.mob.getNode(mob);
    if (!mobNode) {
        return {};
    }
    const variables = (mobNode as MobMythicNode).missingVariables;

    const ret: Schema = {};
    variables.forEach((value) => {
        ret[value] = {
            type: SchemaElementTypes.STRING,
            description: `Variable for mob ${mob}`,
        };
    });
    return ret;
}
