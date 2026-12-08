import { LegacyEnum, LegacyMechanic, readLegacyEnum, readLegacyMechanics } from './legacyDatasets';
import { Enum } from './types/Enum';
import { Mechanic } from './types/Mechanic';
import { ScribeMechanicHandler } from './ScribeMechanic';

const VERSION = 2;

/** A Mechanic as users can write it. */
type WrittenMechanic = Omit<Mechanic, 'attributes'> & Partial<Pick<Mechanic, 'attributes'>>;

/**
 * The Mechanics of a Custom dataset's file, whatever its shape. It throws when it cannot, or when
 * one of them extends a Mechanic of a registry that is not known, as `nosuch:Foo`.
 */
export function parseCustomMechanics(content: unknown): Mechanic[] {
    const mechanics = parse(content, (data, isLegacy) => {
        if (!Array.isArray(data)) {
            throw new Error('It is not a list of mechanics');
        }
        return isLegacy
            ? readLegacyMechanics(data as LegacyMechanic[])
            : (data as WrittenMechanic[]).map((mechanic) => ({
                  ...mechanic,
                  attributes: mechanic.attributes ?? [],
              }));
    });
    mechanics.forEach(checkRegistryOfExtends);
    return mechanics;
}

/** An `extends` with a registry, as `targeter:Foo`, names one of the registries. */
function checkRegistryOfExtends({ class: name, extends: parent }: Mechanic): void {
    if (!parent?.includes(':')) {
        return;
    }
    const registry = parent.split(':')[0].toLowerCase();
    if (!Object.hasOwn(ScribeMechanicHandler.registry, registry)) {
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
