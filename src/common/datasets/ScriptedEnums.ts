import type { MythicNode } from '@common/mythicnodes/MythicNode';
import { NodeStore } from '@common/mythicnodes/nodeStore';
import { generateNumbersInRange } from '@common/utils/schemautils';
import { Schema } from '@common/objectInfos';

import { EnumDatasetValue } from './types/Enum';
import { getSchema } from './schemaDatasets';
import { AbstractScribeMechanicRegistry, ScribeMechanicHandler } from './ScribeMechanic';
import { ScribeEnumHandlerImpl } from './ScribeEnum';
import { scriptedEnums } from './enumSources';

/** The store whose Nodes the Enums of Nodes found in files list. Until it is set, an empty one. */
let nodesInFiles = new NodeStore();

/** Sets the store whose Nodes the Enums of Nodes found in files list: the extension's. */
export function setNodesInFiles(store: NodeStore): void {
    nodesInFiles = store;
}

function fromMechanicRegistryToEnum(
    registry: AbstractScribeMechanicRegistry,
    nameParser: (name: string) => string = (name) => name
): Map<string, EnumDatasetValue> {
    const mechanics: Map<string, EnumDatasetValue> = new Map();
    registry.getMechanics().forEach((mechanic) => {
        mechanic.name.forEach((name) => {
            mechanics.set(nameParser(name), { description: mechanic.description ?? undefined });
        });
    });
    return mechanics;
}
function fromMythicNodeToEnum(nodes: Map<string, MythicNode>): Map<string, EnumDatasetValue> {
    const metaskills: Map<string, EnumDatasetValue> = new Map();
    nodes.forEach((node) => {
        metaskills.set(node.name.text, { description: node.description.text || '' });
    });
    return metaskills;
}

function fromSchemaToEnum(schema: Schema): Map<string, EnumDatasetValue> {
    const schemaEnum: Map<string, EnumDatasetValue> = new Map();
    Object.entries(schema).forEach(([key, value]) => {
        // An Alias is not offered: only its option is.
        if (!value.aliasOf) {
            schemaEnum.set(key, { description: value.description });
        }
    });
    return schemaEnum;
}

export function addScriptedEnums(
    enumHandler: ScribeEnumHandlerImpl,
    mechanicHandler: typeof ScribeMechanicHandler
) {
    // mechanic List-related datasets
    enumHandler.addScriptedEnum(scriptedEnums.MechanicList, () =>
        fromMechanicRegistryToEnum(mechanicHandler.registry.mechanic)
    );
    enumHandler.addScriptedEnum(scriptedEnums.TargeterList, () =>
        fromMechanicRegistryToEnum(mechanicHandler.registry.targeter)
    );
    enumHandler.addScriptedEnum(scriptedEnums.TriggerList, () =>
        fromMechanicRegistryToEnum(mechanicHandler.registry.trigger)
    );
    enumHandler.addScriptedEnum(scriptedEnums.ConditionList, () =>
        fromMechanicRegistryToEnum(mechanicHandler.registry.condition)
    );
    enumHandler.addScriptedEnum(scriptedEnums.Targeter, () =>
        fromMechanicRegistryToEnum(mechanicHandler.registry.targeter, (name) => '@' + name)
    );
    enumHandler.addScriptedEnum(scriptedEnums.Trigger, () =>
        fromMechanicRegistryToEnum(mechanicHandler.registry.trigger, (name) => '~' + name)
    );

    // Special cases
    enumHandler.addScriptedEnum(scriptedEnums.Item, () => {
        const mythicitems = fromMythicNodeToEnum(nodesInFiles.namedNodesOf('item'));
        const paperitems = enumHandler.getEnum('material')!.getDataset();
        return new Map([...mythicitems, ...paperitems]);
    });
    enumHandler.addScriptedEnum(scriptedEnums.ReagentValue, () => {
        const ret = fromMythicNodeToEnum(nodesInFiles.namedNodesOf('stat'));
        const ret2 = new Map<string, EnumDatasetValue>();
        ret.forEach((value, key) => {
            ret2.set('stat.' + key, value);
        });
        generateNumbersInRange(0, 5, 1, true).forEach((value) => {
            ret2.set(value, { description: '' });
        });
        return ret2;
    });
    enumHandler.addScriptedEnum(scriptedEnums.Spell, () => {
        const metaskills = nodesInFiles.namedNodesOf('metaskill');
        const spells = new Map<string, MythicNode>();
        metaskills.forEach((value, key) => {
            if (value.metadata.get('spell') === true) {
                spells.set(key, value);
            }
        });
        return fromMythicNodeToEnum(spells);
    });
    enumHandler.addScriptedEnum(scriptedEnums.Furniture, () => {
        const items = nodesInFiles.namedNodesOf('item');
        const furnitures = new Map<string, MythicNode>();
        items.forEach((value, key) => {
            if (value.getTemplatedMetadata<string>('type', nodesInFiles) === 'furniture') {
                furnitures.set(key, value);
            }
        });
        return fromMythicNodeToEnum(furnitures);
    });
    enumHandler.addScriptedEnum(scriptedEnums.CustomBlock, () => {
        const items = nodesInFiles.namedNodesOf('item');
        const customBlocks = new Map<string, MythicNode>();
        items.forEach((value, key) => {
            if (value.getTemplatedMetadata<string>('type', nodesInFiles) === 'block') {
                customBlocks.set(key, value);
            }
        });
        return fromMythicNodeToEnum(customBlocks);
    });
    enumHandler.addScriptedEnum(scriptedEnums.Block, () => {
        const customBlocks = enumHandler.getEnum(scriptedEnums.CustomBlock)!.getDataset();
        const paperitems = enumHandler.getEnum('material')!.getDataset();
        return new Map([...customBlocks, ...paperitems]);
    });

    // Node-related datasets
    enumHandler.addScriptedEnum(scriptedEnums.Mob, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('mob'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.MythicItem, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('item'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.Metaskill, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('metaskill'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.Droptable, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('droptable'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.Stat, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('stat'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.Pin, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('pin'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.CustomPlaceholder, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('placeholder'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.RandomSpawn, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('randomspawn'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.EquipmentSet, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('equipmentset'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.Archetype, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('archetype'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.Reagent, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('reagent'))
    );
    enumHandler.addScriptedEnum(scriptedEnums.Menu, () =>
        fromMythicNodeToEnum(nodesInFiles.namedNodesOf('menu'))
    );

    // Schemas
    const schemaEnums: [scriptedEnums, string][] = [
        [scriptedEnums.MobSchema, 'mob'],
        [scriptedEnums.ItemSchema, 'item'],
        [scriptedEnums.MetaskillSchema, 'metaskill'],
        [scriptedEnums.DroptableSchema, 'droptable'],
        [scriptedEnums.StatSchema, 'stat'],
        [scriptedEnums.RandomSpawnSchema, 'randomspawn'],
        [scriptedEnums.PlaceholderSchema, 'placeholder'],
        [scriptedEnums.EquipmentSetSchema, 'equipmentset'],
        [scriptedEnums.ReagentSchema, 'reagent'],
        [scriptedEnums.MenuSchema, 'menu'],
        [scriptedEnums.AchievementSchema, 'achievement'],
    ];
    schemaEnums.forEach(([identifier, name]) => {
        enumHandler.addScriptedEnum(identifier, () => fromSchemaToEnum(getSchema(name)));
    });
}
