import {
    type BuiltInDatasets,
    VERSIONLESS_ENUMS_FOLDER,
    versionEnumsFolder,
} from './publishedDatasets';

/** The paths of the Enums that are the same in every Minecraft version. */
export function versionlessEnumPaths(datasets: BuiltInDatasets): string[] {
    return datasets.pathsIn(VERSIONLESS_ENUMS_FOLDER);
}

/** The paths of the Enums of this Minecraft version alone: none without a version. */
export function versionEnumPaths(
    datasets: BuiltInDatasets,
    minecraftVersion: string | undefined
): string[] {
    return minecraftVersion ? datasets.pathsIn(versionEnumsFolder(minecraftVersion)) : [];
}

/**
 * The Enums that the code builds, as they are format: the Datasets compose the others (see
 * `composedEnums.ts`).
 */
export enum formatEnums {
    Color = 'color',
    RGBColor = 'rgbcolor',
    Boolean = 'boolean',
}

export enum attributeSpecialValues {
    conditions = 'conditions',
    auracomponents = 'auracomponents',
}
