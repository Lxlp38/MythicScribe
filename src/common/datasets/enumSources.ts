import { type BuiltInDatasets } from './publishedDatasets';

/** The folder of the Enums that are the same in every Minecraft version. */
const VERSIONLESS_ENUMS_FOLDER = 'mythic';

/** The paths of the Enums that are the same in every Minecraft version. */
export function versionlessEnumPaths(datasets: BuiltInDatasets): string[] {
    return datasets.pathsIn(VERSIONLESS_ENUMS_FOLDER);
}

/** The paths of the Enums of this Minecraft version alone: none without a version. */
export function versionEnumPaths(
    datasets: BuiltInDatasets,
    minecraftVersion: string | undefined
): string[] {
    return minecraftVersion ? datasets.pathsIn(`versions/${minecraftVersion}`) : [];
}

export enum scriptedEnums {
    Color = 'color',
    RGBColor = 'rgbcolor',
    Boolean = 'boolean',

    // List of all mechanic types
    MechanicList = 'mechaniclist',
    TargeterList = 'targeterlist',
    TriggerList = 'triggerlist',
    ConditionList = 'conditionlist',

    // Node-related datasets
    Mob = 'mob',
    Metaskill = 'metaskill',
    Droptable = 'droptable',
    Stat = 'stat',
    Pin = 'pin',
    CustomPlaceholder = 'customplaceholder',
    RandomSpawn = 'randomspawn',
    EquipmentSet = 'equipmentset',
    MythicItem = 'mythicitem',
    Archetype = 'archetype',
    Reagent = 'reagent',
    Menu = 'menu',
    Achievement = 'achievement',

    // Specialized datasets
    Item = 'item',
    Targeter = 'targeter',
    Trigger = 'trigger',
    ReagentValue = 'reagentvalue',
    Spell = 'spell',
    Furniture = 'furniture',
    CustomBlock = 'customblock',
    Block = 'block',

    // First "level" of the schemas, without nested keys
    MobSchema = 'mobschema',
    ItemSchema = 'itemschema',
    MetaskillSchema = 'metaskillschema',
    DroptableSchema = 'droptableschema',
    StatSchema = 'statschema',
    RandomSpawnSchema = 'randomspawnschema',
    PlaceholderSchema = 'placeholderschema',
    EquipmentSetSchema = 'equipmentsetschema',
    ReagentSchema = 'reagentschema',
    MenuSchema = 'menuschema',
    AchievementSchema = 'achievementschema',
}

export enum attributeSpecialValues {
    conditions = 'conditions',
    auracomponents = 'auracomponents',
}
