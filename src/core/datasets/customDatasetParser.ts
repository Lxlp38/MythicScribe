import { LegacyEnum, LegacyMechanic, readLegacyEnum, readLegacyMechanics } from './legacyDatasets';
import { type FileType } from '../fileTypes';
import { ComposedEnum, Enum } from './types/Enum';
import { Mechanic } from './types/Mechanic';
import { type SchemaDataset } from './types/Schema';
import { type MetaKeyword, type Placeholder, type PlaceholderDataset } from './types/Placeholder';
import { extendsKnownRegistry } from './ScribeMechanic';

const VERSION = 2;

/** A Mechanic as users can write it. */
type WrittenMechanic = Omit<Mechanic, 'attributes'> & Partial<Pick<Mechanic, 'attributes'>>;

/**
 * The Mechanics of a Custom dataset's file, whatever its shape. It throws when it cannot, or when
 * one of them extends a Mechanic of a registry that is not known, as `nosuch:Foo`.
 */
export function parseCustomMechanics(content: unknown): Mechanic[] {
    return parse(content, (data, isLegacy) => {
        if (!isLegacy) {
            return readMechanicDataset(data);
        }
        if (!Array.isArray(data)) {
            throw new Error('It is not a list of mechanics');
        }
        const mechanics = readLegacyMechanics(data as LegacyMechanic[]);
        mechanics.forEach(checkRegistryOfExtends);
        return mechanics;
    });
}

/**
 * The Mechanics of a Dataset of Mechanics in the shape of today. It throws when it cannot, or
 * when one of them extends a Mechanic of a registry that is not known.
 */
export function readMechanicDataset(data: unknown): Mechanic[] {
    if (!Array.isArray(data)) {
        throw new Error('It is not a list of mechanics');
    }
    const mechanics = (data as WrittenMechanic[]).map((mechanic) => ({
        ...mechanic,
        attributes: mechanic.attributes ?? [],
    }));
    mechanics.forEach(checkRegistryOfExtends);
    return mechanics;
}

/** An `extends` with a registry, as `targeter:Foo`, names one of the registries. */
function checkRegistryOfExtends({ class: name, extends: parent }: Mechanic): void {
    if (parent && !extendsKnownRegistry(parent)) {
        const registry = parent.split(':')[0].toLowerCase();
        throw new Error(`${name} extends ${parent}, but no registry is called ${registry}`);
    }
}

/** The values of a Custom dataset's Enum file, whatever its shape. It throws when it cannot. */
export function parseCustomEnum(content: unknown): Enum {
    return parse(content, (data, isLegacy) => {
        if (typeof data !== 'object' || data === null) {
            throw new Error('It is not a set of values');
        }
        return isLegacy ? readLegacyEnum(data as LegacyEnum) : (data as Enum);
    });
}

function parse<T>(content: unknown, read: (data: unknown, isLegacy: boolean) => T): T {
    if (!isVersioned(content)) {
        return read(content, true);
    }
    if (content.version !== VERSION) {
        throw new Error(`Version ${JSON.stringify(content.version)} is not known`);
    }
    return read(content.data, false);
}

/** An old Enum can have values called `version` and `data`, but those are objects. */
function isVersioned(content: unknown): content is { version: unknown; data?: unknown } {
    return (
        typeof content === 'object' &&
        content !== null &&
        'version' in content &&
        (typeof content.version === 'number' || typeof content.version === 'string')
    );
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The values of an Enum Dataset in the shape of today. It throws when it is no set of values. */
export function readEnumDataset(data: unknown): Enum {
    if (!isObject(data)) {
        throw new Error('It is not a set of values');
    }
    return data as Enum;
}

/** An object of objects by key, such as the options of a Schema. It throws for anything else. */
function readObjectsByKey(data: unknown, what: string): Record<string, Record<string, unknown>> {
    if (!isObject(data)) {
        throw new Error(`It is not a set of ${what}`);
    }
    for (const [key, value] of Object.entries(data)) {
        if (!isObject(value)) {
            throw new Error(`Its ${key} is not one of ${what}`);
        }
    }
    return data as Record<string, Record<string, unknown>>;
}

/** The options of a Schema Dataset. It throws when it is no set of options. */
export function readSchemaDataset(data: unknown): SchemaDataset {
    return readObjectsByKey(data, 'options') as unknown as SchemaDataset;
}

/** The File types of a Dataset of File types. It throws when one of them has no title. */
export function readFileTypeDataset(data: unknown): Record<string, FileType> {
    const fileTypes = readObjectsByKey(data, 'File types');
    for (const [key, { title }] of Object.entries(fileTypes)) {
        if (typeof title !== 'string') {
            throw new Error(`The File type ${key} has no title`);
        }
    }
    return fileTypes as unknown as Record<string, FileType>;
}

/** A Composed Enum Dataset. It throws when it has no list of parts. */
export function readComposedEnumDataset(data: unknown): ComposedEnum {
    if (!isObject(data) || !Array.isArray(data.parts)) {
        throw new Error('It is not a Composed Enum: it has no list of parts');
    }
    return data as unknown as ComposedEnum;
}

/**
 * The Placeholders of a Placeholder Dataset, by their names: one without aliases has none. It
 * throws when it is no object of Placeholders.
 */
export function readPlaceholderDataset(data: unknown): PlaceholderDataset {
    if (!isObject(data)) {
        throw new Error('It is not a set of placeholders');
    }
    return Object.fromEntries(
        Object.entries(data).map(([name, placeholder]) => {
            if (!isObject(placeholder)) {
                throw new Error(`The placeholder ${name} is not an object`);
            }
            const written = placeholder as Partial<Placeholder>;
            const aliases = written.aliases ?? [];
            if (!isListOfText(aliases)) {
                throw new Error(`The aliases of the placeholder ${name} are not a list of names`);
            }
            return [name, { ...written, aliases } as Placeholder];
        })
    );
}

/**
 * The Meta keywords of the Meta keyword Dataset. It throws when it is no list of them, each with
 * its `keyword`, `originType` and `returnType`.
 */
export function readMetaKeywordDataset(data: unknown): MetaKeyword[] {
    if (!Array.isArray(data)) {
        throw new Error('It is not a list of meta keywords');
    }
    for (const metaKeyword of data) {
        const fields = ['keyword', 'originType', 'returnType'] as const;
        const missing = fields.filter(
            (field) => !isObject(metaKeyword) || typeof metaKeyword[field] !== 'string'
        );
        if (missing.length > 0) {
            throw new Error(
                `The meta keyword ${JSON.stringify(metaKeyword)} has no ${missing.join(', ')}`
            );
        }
    }
    return data as MetaKeyword[];
}

function isListOfText(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
}
