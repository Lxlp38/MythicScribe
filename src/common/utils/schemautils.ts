import {
    SchemaElement,
    Schema,
    SchemaElementSpecialKeys,
    SchemaElementTypes,
    getKeySchema,
    ArrayKeySchemaElement,
} from '../objectInfos';
import { isPluginEnabled } from '../providers/configProvider';

/**
 * Generates an array of numbers in a specified range, formatted as strings.
 *
 * @param min - The minimum value of the range.
 * @param max - The maximum value of the range.
 * @param step - The step value to increment by.
 * @param float - Whether to generate floating-point numbers. Defaults to `false`.
 * @param start - An optional starting value to include in the result. Defaults to `null`.
 * @returns An array of numbers in the specified range, formatted as strings.
 */
export function generateNumbersInRange(
    min: number,
    max: number,
    step: number,
    float: boolean = false,
    start: number | null = null
): string[] {
    const result = [];

    if (start) {
        result.push(start.toString());
        min += step;
    }

    if (!float) {
        for (let i = min; i <= max; i += step) {
            result.push(i.toString());
        }
        return result;
    }

    for (let i = min; i <= max; i += step) {
        result.push(i.toFixed(2).toString());
    }
    return result;
}

/**
 * Filters a schema object by removing entries associated with plugins that are not enabled.
 * This function recursively processes nested schemas to ensure all levels are filtered.
 *
 * @param schema - The schema object to be filtered. Each key in the schema is expected to have
 *                 an associated value that may include a `plugin` property and optionally a `keys` property.
 *                 - `plugin`: Specifies the plugin associated with the schema entry.
 *                 - `keys`: Represents nested schema entries, which can either be an object or a function.
 *
 * @returns A new schema object containing only the entries associated with enabled plugins.
 *          Nested schemas are also filtered recursively.
 */
export function filterSchemaWithEnabledPlugins(schema: Schema): Schema {
    const filteredSchema: Schema = {};
    for (const key in schema) {
        const value = schema[key];
        if (!isPluginEnabled(value.plugin)) {
            continue;
        }

        if (!('keys' in value) || !value.keys) {
            filteredSchema[key] = value;
            continue;
        }

        const keys = value.keys;
        // The Schema itself stays whole: the plugin can be enabled again.
        filteredSchema[key] = {
            ...value,
            keys:
                typeof keys === 'function'
                    ? () => filterSchemaWithEnabledPlugins(keys())
                    : filterSchemaWithEnabledPlugins(keys),
        } as SchemaElement;
    }
    return filteredSchema;
}

/**
 * Retrieves a specific schema element from a nested schema structure based on the provided keys.
 *
 * @param keys - An array of strings representing the path to the desired schema element.
 *               The first element corresponds to the top-level key, and subsequent elements
 *               represent nested keys.
 * @param type - The root schema object from which the search begins.
 *
 * @returns The schema element corresponding to the provided keys, or `undefined` if the
 *          element is not found or the path is invalid.
 */
export function getSchemaElement(keys: string[], type: Schema): SchemaElement | undefined {
    const key = keys[0];
    keys = keys.slice(1);
    let object = type[key];
    if (!object && SchemaElementSpecialKeys.ARRAYKEY in type) {
        const maybeObject = type[SchemaElementSpecialKeys.ARRAYKEY]!;
        const possibleKeys = (maybeObject as ArrayKeySchemaElement).possibleKeyValues();
        if (possibleKeys.has(key)) {
            object = type[SchemaElementSpecialKeys.ARRAYKEY]!;
            object.description = possibleKeys.get(key)?.description || '';
        }
    }
    if (!object) {
        return handleSpecialSchemaElements(keys, type);
    }
    if (keys.length === 0) {
        return object;
    }
    if (object.type === SchemaElementTypes.KEY && object.keys) {
        const newobject = object.keys;
        return getSchemaElement(keys, getKeySchema(newobject));
    }
    return undefined;
}

/**
 * Handles special schema elements by checking for wildcard keys in the schema type.
 * @param keys - An array of string keys to process
 * @param type - The schema object to evaluate for special elements
 * @returns The resolved schema element if a wildkey is found, otherwise undefined
 */
function handleSpecialSchemaElements(keys: string[], type: Schema): SchemaElement | undefined {
    if (SchemaElementSpecialKeys.WILDKEY in type) {
        const wildkey = handleWildKeySchemaElement(keys, type);
        if (wildkey) {
            return wildkey;
        }
    }
    return undefined;
}

function handleWildKeySchemaElement(keys: string[], type: Schema): SchemaElement | undefined {
    const wildcardObject = type[SchemaElementSpecialKeys.WILDKEY]!;
    if (keys.length === 0) {
        return wildcardObject;
    }
    if (wildcardObject.type === 'list' && wildcardObject.keys) {
        // The first key is the dynamic map key. Resolve the list itself when
        // the cursor is on its dash, or resolve the list-entry schema when a
        // field inside that map entry is being completed.
        if (keys.length === 1) {
            return wildcardObject;
        }
        return getSchemaElement(keys.slice(1), getKeySchema(wildcardObject.keys));
    }
    if ('keys' in wildcardObject && wildcardObject.keys) {
        const wildcardSchema = getKeySchema(wildcardObject.keys);
        if (wildcardSchema === type) {
            return wildcardObject;
        }
        return getSchemaElement(keys, wildcardSchema);
    }
    return undefined;
}
