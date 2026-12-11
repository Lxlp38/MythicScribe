import { LegacyEnum, LegacyMechanic, readLegacyEnum, readLegacyMechanics } from './legacyDatasets';
import { type FileType } from '../fileTypes';
import { ComposedEnum, type ComposedEnumPart, Enum } from './types/Enum';
import { Mechanic } from './types/Mechanic';
import { type SchemaDataset } from './types/Schema';
import { type MetaKeyword, type Placeholder, type PlaceholderDataset } from './types/Placeholder';
import { extendsKnownRegistry } from './ScribeMechanic';
import { isObject } from './publishedDatasets';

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
        return checkMechanics(readLegacyMechanics(data as LegacyMechanic[]));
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
    for (const mechanic of data) {
        if (!isObject(mechanic)) {
            throw new Error(`The mechanic ${JSON.stringify(mechanic)} is not an object`);
        }
    }
    return checkMechanics(
        (data as WrittenMechanic[]).map((mechanic) => ({
            ...mechanic,
            attributes: mechanic.attributes ?? [],
        }))
    );
}

/**
 * The Mechanics, once each has what the registries read of it: names, a class, and the fields
 * they have of the right kind. It throws for the first one that does not, or that extends a
 * Mechanic of a registry that is not known.
 */
function checkMechanics(mechanics: Mechanic[]): Mechanic[] {
    for (const mechanic of mechanics) {
        const about = `The mechanic ${JSON.stringify(mechanic.class ?? mechanic.name)}`;
        checkFields(mechanic, about, {
            name: [isListOfText, 'a list of names', true],
            class: [isText, 'text', true],
            plugin: [isText, 'text'],
            extends: [isText, 'text'],
            implements: [isListOfText, 'a list of names'],
            names: [isText, 'text'],
            attributes: [Array.isArray, 'a list of attributes', true],
        });
        mechanic.attributes.forEach((attribute) => checkAttribute(attribute, about));
        checkRegistryOfExtends(mechanic);
    }
    return mechanics;
}

/** Throws when an Attribute lacks what a Mechanic reads of it: its names, its Enum's name. */
function checkAttribute(attribute: unknown, of: string): void {
    if (!isObject(attribute)) {
        throw new Error(`${of} has an attribute that is not an object`);
    }
    checkFields(attribute, `An attribute of ${of.replace(/^The /, 'the ')}`, {
        name: [isListOfText, 'a list of names', true],
        enum: [isText, 'text'],
        of: [isText, 'text'],
        values: [isListOfValues, 'a list of values'],
    });
}

/** What a field must be: a check, what it is in words, and whether it must be there. */
type FieldRule = [is: (value: unknown) => boolean, what: string, required?: boolean];

/**
 * Throws, naming `about`, when a field is missing that must be there, or when one that is there
 * is not what its rule says. A field that is `null` counts as there.
 */
function checkFields(object: object, about: string, rules: Record<string, FieldRule>): void {
    for (const [field, [is, what, required]] of Object.entries(rules)) {
        const value = (object as Record<string, unknown>)[field];
        if (value === undefined ? required : !is(value)) {
            throw new Error(`${about} has no ${field} that is ${what}`);
        }
    }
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
        return checkEnumValues(isLegacy ? readLegacyEnum(data as LegacyEnum) : (data as Enum));
    });
}

/**
 * The values of an Enum, once each has what the Enums read of it: it is an object, its names a
 * list of text, its Attributes those of a Mechanic. It throws for the first one that does not.
 */
function checkEnumValues(values: Enum): Enum {
    for (const [key, value] of Object.entries(values)) {
        const about = `The value ${key}`;
        if (!isObject(value)) {
            throw new Error(`${about} is not an object`);
        }
        checkFields(value, about, {
            name: [isListOfText, 'a list of names'],
            attributes: [Array.isArray, 'a list of attributes'],
        });
        for (const attribute of (value.attributes as unknown[] | undefined) ?? []) {
            checkAttribute(attribute, about);
        }
    }
    return values;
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

/** The values of an Enum Dataset in the shape of today. It throws when it is no set of values. */
export function readEnumDataset(data: unknown): Enum {
    if (!isObject(data)) {
        throw new Error('It is not a set of values');
    }
    return checkEnumValues(data as Enum);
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

/**
 * The options of a Schema Dataset. It throws when it is no set of options, or when an Option, or
 * one of its section or its parts, lacks what the Schemas read of it.
 */
export function readSchemaDataset(data: unknown): SchemaDataset {
    return checkOptions(readObjectsByKey(data, 'options'), 'The Schema');
}

/** The Options of a Schema or a section, once each has what the Schemas read of it. */
function checkOptions(options: Record<string, Record<string, unknown>>, of: string): SchemaDataset {
    for (const [key, option] of Object.entries(options)) {
        checkOption(option, `The option ${key} of ${of.replace(/^The /, 'the ')}`);
    }
    return options as unknown as SchemaDataset;
}

/**
 * Throws when an Option lacks what the Schemas read of it: its Aliases, values, triggers and
 * names, what it extends, and the Options of its section and its parts, which are read the same.
 */
function checkOption(option: unknown, about: string): void {
    if (!isObject(option)) {
        throw new Error(`${about} is not an object`);
    }
    checkFields(option, about, {
        aliases: [isListOfText, 'a list of names'],
        values: [isListOfValues, 'a list of values'],
        triggers: [isListOfText, 'a list of names'],
        enum: [isText, 'text'],
        of: [isText, 'text'],
        names: [isText, 'text'],
        extends: [isText, 'text'],
        keys: [isObject, 'a set of options'],
        parts: [Array.isArray, 'a list of options'],
    });
    if (option.keys !== undefined) {
        checkOptions(readObjectsByKey(option.keys, 'options'), about);
    }
    for (const [index, part] of ((option.parts as unknown[] | undefined) ?? []).entries()) {
        checkOption(part, `Part ${index + 1} of ${about.replace(/^The /, 'the ')}`);
    }
}

/**
 * The File types of a Dataset of File types. It throws when one of them has no title, or lacks
 * what the File types read of it: the places of its files, its Schema and its sections.
 */
export function readFileTypeDataset(data: unknown): Record<string, FileType> {
    const fileTypes = readObjectsByKey(data, 'File types');
    for (const [key, fileType] of Object.entries(fileTypes)) {
        checkFields(fileType, `The File type ${key}`, {
            title: [isText, 'text', true],
            folder: [isText, 'text'],
            file: [isText, 'text'],
            identifiers: [isListOfText, 'a list of names'],
            schema: [isText, 'text'],
            sections: [isObjectOfText, 'a set of Schema names'],
            builtInNames: [isText, 'text'],
        });
    }
    return fileTypes as unknown as Record<string, FileType>;
}

/**
 * A Composed Enum Dataset. It throws when it has no list of parts, or when a part lacks what the
 * Composed Enums read of it: its prefix, and what its source names.
 */
export function readComposedEnumDataset(data: unknown): ComposedEnum {
    if (!isObject(data) || !Array.isArray(data.parts)) {
        throw new Error('It is not a Composed Enum: it has no list of parts');
    }
    data.parts.forEach((part: unknown, index) => checkPart(part, `Part ${index + 1}`));
    return data as unknown as ComposedEnum;
}

/** What a part of each source must have, besides its prefix. */
const PART_FIELDS: Record<ComposedEnumPart['source'], Record<string, FieldRule>> = {
    nodes: { fileType: [isText, 'text', true], where: [isObject, 'a condition'] },
    enum: { enum: [isText, 'text', true] },
    objects: { objectType: [isText, 'text', true] },
    options: { schema: [isText, 'text', true] },
    values: { values: [isListOfValues, 'a list of values', true] },
};

/** Throws when a part of a Composed Enum is of no source, or lacks what its source reads. */
function checkPart(part: unknown, about: string): void {
    if (!isObject(part)) {
        throw new Error(`${about} is not an object`);
    }
    if (typeof part.source !== 'string' || !Object.hasOwn(PART_FIELDS, part.source)) {
        throw new Error(
            `${about} has no source that is one of ${Object.keys(PART_FIELDS).join(', ')}`
        );
    }
    checkFields(part, about, {
        prefix: [isText, 'text'],
        ...PART_FIELDS[part.source as ComposedEnumPart['source']],
    });
    if (isObject(part.where)) {
        checkFields(part.where, `The where of ${about.toLowerCase()}`, {
            option: [isText, 'text', true],
            value: [
                (value) => isText(value) || typeof value === 'boolean',
                'text or true or false',
                true,
            ],
        });
    }
}

/**
 * The Placeholders of a Placeholder Dataset, by their names: one without aliases has none. It
 * throws when it is no object of Placeholders, or when one has a description or a returnType
 * that is not text.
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
            checkFields(placeholder, `The placeholder ${name}`, {
                description: [isText, 'text'],
                returnType: [isText, 'text'],
            });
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
 * its `keyword`, `originType` and `returnType`, and a `returnValue` of text if it has one.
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
        checkFields(metaKeyword as object, `The meta keyword ${JSON.stringify(metaKeyword)}`, {
            returnValue: [isText, 'text'],
        });
    }
    return data as MetaKeyword[];
}

function isText(value: unknown): value is string {
    return typeof value === 'string';
}

function isListOfText(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(isText);
}

function isObjectOfText(value: unknown): boolean {
    return isObject(value) && Object.values(value).every(isText);
}

/** A list of values as an Attribute or an Option writes them: each a name or a range. */
function isListOfValues(value: unknown): boolean {
    return Array.isArray(value) && value.every((item) => isText(item) || isObject(item));
}
