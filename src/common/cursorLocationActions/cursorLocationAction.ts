import * as vscode from 'vscode';
import { getFileType } from '@common/fileType';

import { MythicMechanic, MythicAttribute, ScribeMechanicHandler } from '../datasets/ScribeMechanic';
import {
    Schema,
    SchemaElement,
    registryKey,
    specialAttributeEnumToRegistryKey,
} from '../objectInfos';
import * as yamlutils from '../utils/yamlutils';
import { MythicNode, MythicNodeHandler } from '../mythicnodes/MythicNode';
import { searchForLinkedAttribute } from '../completions/component/attributeCompletionProvider';
import {
    fromPlaceholderNodeIdentifierToRegistryKey,
    getLastNodeFromPlaceholder,
    removeLastPlaceholderSegment,
} from '../datasets/ScribePlaceholder';
import { getMetaskillActions } from '../datasets/conditionActions';
import { findElement } from '../schemas/schemaElement';
import { LinesOfKey, readMechanicLine } from '../mechanicLine';

type SchemaCallbacks<T> = {
    /** On the name of a key: the key and its element. */
    fileElementFunction: (key: string, element: SchemaElement) => T | undefined;
    attributeFunction: (attribute: MythicAttribute) => Promise<T | undefined>;
    mechanicFunction: (mechanic: MythicMechanic) => Promise<T | undefined>;
};

type NodeCallbacks<T> = {
    node: (node: MythicNode, range: vscode.Range) => vscode.ProviderResult<T>;
    mechanic?: (mechanic: MythicMechanic) => Promise<T | undefined>;
};

export namespace CursorLocationAction {
    export function forSchema<T>(
        document: vscode.TextDocument,
        position: vscode.Position,
        schema: Schema,
        callbacks: SchemaCallbacks<T>,
        /** What the lines under each key are. */
        linesOf: LinesOfKey
    ) {
        const here = findElement(document.getText(), position.line, schema);
        const key = here?.key;
        if (key && position.character >= key.start && position.character < key.end) {
            return key.element ? callbacks.fileElementFunction(key.name, key.element) : undefined;
        }

        const line = readMechanicLine(document.getText(), document.offsetAt(position), linesOf);
        if (!line?.lines) {
            return null;
        }
        const { object, attribute } = line;
        if (line.on === 'object' && object?.mechanic && !object.metaskill) {
            return callbacks.mechanicFunction(object.mechanic);
        }
        if (line.on === 'attribute' && attribute?.attribute) {
            return callbacks.attributeFunction(attribute.attribute);
        }
        return null;
    }

    export function forNode<T>(
        document: vscode.TextDocument,
        position: vscode.Position,
        callbacks: NodeCallbacks<T>
    ) {
        const wordRange = document.getWordRangeAtPosition(position, /[\w\-:]+/g);
        if (!wordRange) {
            return undefined;
        }
        const word = document.getText(wordRange);

        const handlers = [
            () => handleSkill(word, wordRange, callbacks),
            () => handleConditionAction(document, position, word, wordRange, callbacks.node),
            () =>
                handleTemplates(
                    document,
                    document.lineAt(position.line).text,
                    word,
                    wordRange,
                    callbacks.node
                ),
            () => handleLinkedAttribute(document, position, word, wordRange, callbacks.node),
            () => handlePlaceholder(document, position, word, wordRange, callbacks.node),
        ];

        for (const handler of handlers) {
            const result = handler();
            if (result) {
                return result;
            }
        }

        return undefined;
    }
}
function handleSkill<T>(word: string, wordRange: vscode.Range, callbacks: NodeCallbacks<T>) {
    if (word.startsWith('skill:')) {
        const maybeActualMechanic = ScribeMechanicHandler.registry.mechanic.getMechanicByName(word);
        if (maybeActualMechanic && callbacks.mechanic) {
            return callbacks.mechanic(maybeActualMechanic);
        }

        const skillName = word.slice(6);
        const skill = MythicNodeHandler.registry.metaskill.getNode(skillName);
        if (skill) {
            return callbacks.node(
                skill,
                wordRange.with({ start: wordRange.start.translate(0, 6) })
            );
        }
    }
    return undefined;
}

function handleConditionAction<T>(
    document: vscode.TextDocument,
    position: vscode.Position,
    word: string,
    wordRange: vscode.Range,
    callback: (node: MythicNode, range: vscode.Range) => vscode.ProviderResult<T>
) {
    if (getFileType(document.uri)?.key !== 'metaskill') {
        return undefined;
    }
    const lineText = document.lineAt(position.line).text;
    const beforeWord = lineText.slice(0, wordRange.start.character).trim().toLowerCase();
    if (getMetaskillActions().some((keyword) => beforeWord.endsWith(keyword))) {
        const skill = MythicNodeHandler.registry.metaskill.getNode(word);
        if (skill) {
            return callback(skill, wordRange);
        }
    }
    return undefined;
}

function handleTemplates<T>(
    document: vscode.TextDocument,
    lineText: string,
    word: string,
    wordRange: vscode.Range,
    callback: (node: MythicNode, range: vscode.Range) => vscode.ProviderResult<T>
) {
    if (lineText.match(/^\s*Template(s)?\:/)) {
        const type = getFileType(document.uri)?.key;
        const template =
            type === 'mob'
                ? MythicNodeHandler.registry.mob.getNode(word.trim())
                : type === 'item'
                  ? MythicNodeHandler.registry.item.getNode(word.trim())
                  : undefined;
        if (template) {
            return callback(template, wordRange);
        }
    }
    return undefined;
}

function handleLinkedAttribute<T>(
    document: vscode.TextDocument,
    position: vscode.Position,
    word: string,
    wordRange: vscode.Range,
    callback: (node: MythicNode, range: vscode.Range) => vscode.ProviderResult<T>
) {
    const keys = yamlutils.getParentKeys(document, position);
    const attribute = searchForLinkedAttribute(document, position, keys);
    if (!attribute?.enum) {
        return undefined;
    }

    if (!(registryKey as readonly string[]).includes(attribute.enum.identifier)) {
        if (attribute.enum.identifier.toLowerCase() in specialAttributeEnumToRegistryKey) {
            const registryKey = specialAttributeEnumToRegistryKey[attribute.enum.identifier];
            const node = MythicNodeHandler.registry[registryKey].getNode(word);
            if (node) {
                return callback(node, wordRange);
            }
        }
        return undefined;
    }

    const node = MythicNodeHandler.registry[attribute.enum.identifier as registryKey].getNode(word);

    if (!node) {
        return undefined;
    }

    return callback(node, wordRange);
}

function handlePlaceholder<T>(
    document: vscode.TextDocument,
    position: vscode.Position,
    word: string,
    wordRange: vscode.Range,
    callback: (node: MythicNode, range: vscode.Range) => vscode.ProviderResult<T>
) {
    const placeholderWordRange = document.getWordRangeAtPosition(position, /(?<=<)[\w\-_.]+(?=>)/g);
    if (!placeholderWordRange) {
        return undefined;
    }
    const previusPlaceholderTextBeforePosition = placeholderWordRange.with({
        end: position,
    });
    const placeholderText = document.getText(previusPlaceholderTextBeforePosition);
    const placeholderNode = getLastNodeFromPlaceholder(
        removeLastPlaceholderSegment(placeholderText) + '.' + word
    );
    if (!placeholderNode) {
        return undefined;
    }
    const registryKey = fromPlaceholderNodeIdentifierToRegistryKey(placeholderNode);
    if (!registryKey) {
        return undefined;
    }
    const registry = MythicNodeHandler.getRegistry(registryKey);
    if (!registry) {
        return undefined;
    }
    const node = registry.getNode(word);
    if (!node) {
        return undefined;
    }
    return callback(node, wordRange);
}
