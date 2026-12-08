import { type BuiltInDatasets, CONDITION_ACTIONS_DATASET } from './publishedDatasets';
import { Enum, EnumDatasetValue } from './types/Enum';

/** The condition actions by their names, in lower case, the short ones included. */
const actions = new Map<string, EnumDatasetValue>();

export function setConditionActions(data: Enum): void {
    actions.clear();
    for (const [name, action] of Object.entries(data)) {
        for (const alias of [name, ...(action.name ?? [])]) {
            actions.set(alias.toLowerCase(), action);
        }
    }
}

/** Read with the Datasets, as the scan of the user's files needs them. */
export function readConditionActions(datasets: BuiltInDatasets): Enum {
    return datasets.object(CONDITION_ACTIONS_DATASET);
}

export function getConditionActions(): string[] {
    return [...actions.keys()];
}

export function isConditionAction(word: string): boolean {
    return actions.has(word.toLowerCase());
}

/** The Enum that what comes after an action is a value of. */
export function getArgumentEnum(action: string): string | undefined {
    return actions.get(action.toLowerCase())?.argument?.enum;
}
