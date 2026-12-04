import * as vscode from 'vscode';

import { atlasDataNode } from './AtlasNode';
import { ScribeCloneableFile } from './ScribeCloneableFile';
import { AtlasFileNodeImpl } from './types/AtlasNode';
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

/** Loaded with the Datasets, as the scan of the user's files needs them. */
export async function loadConditionActions(context: vscode.ExtensionContext): Promise<void> {
    const file = atlasDataNode.getNode('mythic/conditionaction.json');
    if (file instanceof AtlasFileNodeImpl) {
        const data = await new ScribeCloneableFile<Enum>(context, file).get();
        setConditionActions(data as unknown as Enum);
    }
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

/** The actions that cast a metaskill. */
export function getMetaskillActions(): string[] {
    return getConditionActions().filter((action) => getArgumentEnum(action) === 'metaskill');
}
