import { getLogger } from '../providers/loggerProvider';
import { LegacyEnum, LegacyMechanic, readLegacyEnum, readLegacyMechanics } from './legacyDatasets';
import { Enum } from './types/Enum';
import { Mechanic } from './types/Mechanic';

const VERSION = 2;

/** A Mechanic as users can write it. */
type WrittenMechanic = Omit<Mechanic, 'attributes'> & Partial<Pick<Mechanic, 'attributes'>>;

/** The Mechanics of a custom dataset's file, whatever its shape. `source` is its path or link. */
export function parseCustomMechanics(content: unknown, source: string): Mechanic[] {
    return (
        parse(content, source, (data, isLegacy) => {
            if (!Array.isArray(data)) {
                throw new Error('It is not a list of mechanics');
            }
            return isLegacy
                ? readLegacyMechanics(data as LegacyMechanic[])
                : (data as WrittenMechanic[]).map((mechanic) => ({
                      ...mechanic,
                      attributes: mechanic.attributes ?? [],
                  }));
        }) ?? []
    );
}

/** The values of a custom Enum's file, whatever its shape. `source` is its path or link. */
export function parseCustomEnum(content: unknown, source: string): Enum {
    return (
        parse(content, source, (data, isLegacy) => {
            if (typeof data !== 'object' || data === null) {
                throw new Error('It is not a set of values');
            }
            return isLegacy ? readLegacyEnum(data as LegacyEnum) : (data as Enum);
        }) ?? {}
    );
}

function parse<T>(
    content: unknown,
    source: string,
    read: (data: unknown, isLegacy: boolean) => T
): T | undefined {
    try {
        if (!isVersioned(content)) {
            return read(content, true);
        }
        if (content.version !== VERSION) {
            throw new Error(`Version ${JSON.stringify(content.version)} is not known`);
        }
        return read(content.data, false);
    } catch (error) {
        getLogger().error(error, `Couldn't load the custom dataset ${source}`);
        return undefined;
    }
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
