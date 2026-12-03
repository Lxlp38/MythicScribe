import { getSchema } from '@common/datasets/schemaDatasets';
import { Schema, registryKey } from '@common/objectInfos';
import {
    fileRegexConfigCache,
    checkMythicMobsFile,
    checkFileEnabled,
} from '@common/providers/configProvider';
import * as vscode from 'vscode';

interface FileTypeInfo {
    schema?: Schema;
    key: registryKey;
    configKey: keyof typeof fileRegexConfigCache;
}
export const FileTypeInfoMap: {
    [K in registryKey]: FileTypeInfo;
} = {
    metaskill: {
        schema: getSchema('metaskill'),
        key: 'metaskill',
        configKey: 'Metaskill',
    },
    mob: {
        schema: getSchema('mob'),
        key: 'mob',
        configKey: 'Mob',
    },
    item: {
        schema: getSchema('item'),
        key: 'item',
        configKey: 'Item',
    },
    droptable: {
        schema: getSchema('droptable'),
        key: 'droptable',
        configKey: 'Droptable',
    },
    stat: {
        schema: getSchema('stat'),
        key: 'stat',
        configKey: 'Stat',
    },
    pin: {
        schema: undefined,
        key: 'pin',
        configKey: 'Pin',
    },
    placeholder: {
        schema: getSchema('placeholder'),
        key: 'placeholder',
        configKey: 'Placeholder',
    },
    randomspawn: {
        schema: getSchema('randomspawn'),
        key: 'randomspawn',
        configKey: 'RandomSpawn',
    },
    equipmentset: {
        schema: getSchema('equipmentset'),
        key: 'equipmentset',
        configKey: 'EquipmentSet',
    },
    archetype: {
        schema: getSchema('archetype'),
        key: 'archetype',
        configKey: 'Archetype',
    },
    talenttree: {
        schema: getSchema('talenttree'),
        key: 'talenttree',
        configKey: 'TalentTree',
    },
    reagent: {
        schema: getSchema('reagent'),
        key: 'reagent',
        configKey: 'Reagent',
    },
    experiencecurve: {
        schema: getSchema('experiencecurve'),
        key: 'experiencecurve',
        configKey: 'ExperienceCurve',
    },
    experiencesource: {
        schema: getSchema('experiencesource'),
        key: 'experiencesource',
        configKey: 'ExperienceSource',
    },
    point: {
        schema: getSchema('point'),
        key: 'point',
        configKey: 'Point',
    },
    menu: {
        schema: getSchema('menu'),
        key: 'menu',
        configKey: 'Menu',
    },
    achievement: {
        schema: getSchema('achievement'),
        key: 'achievement',
        configKey: 'Achievement',
    },
    enchantment: {
        schema: getSchema('enchantment'),
        key: 'enchantment',
        configKey: 'Enchantment',
    },
};

export function checkFileType(uri: vscode.Uri): FileTypeInfo | undefined {
    if (!checkMythicMobsFile(uri)) {
        return undefined;
    }
    for (const info of Object.values(FileTypeInfoMap)) {
        if (info.configKey && checkFileEnabled(uri, info.configKey)) {
            return info;
        }
    }
    return undefined;
}
