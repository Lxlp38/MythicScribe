import * as vscode from 'vscode';
import { getFileType } from '@common/fileType';
import { findLinkAt, kindsOf, LinkFileType } from '@common/links';

import { MythicMechanic, MythicAttribute } from '../datasets/ScribeMechanic';
import { Schema, SchemaElement } from '../objectInfos';
import { MythicNode } from '../mythicnodes/MythicNode';
import { nodeStore } from '../mythicnodes/nodeStore';
import { findElement } from '../schemas/schemaElement';
import { keysOfLines, LinesOfKey, readMechanicLine } from '../mechanicLine';

type SchemaCallbacks<T> = {
    /** On the name of a key: the key and its element. */
    fileElementFunction: (key: string, element: SchemaElement) => T | undefined;
    attributeFunction: (attribute: MythicAttribute) => Promise<T | undefined>;
    mechanicFunction: (mechanic: MythicMechanic) => Promise<T | undefined>;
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

    /**
     * On a Link: the Node it names, and where the Link is. The Link is found in the text on
     * screen, the Node in the document store.
     */
    export function forNode<T>(
        document: vscode.TextDocument,
        position: vscode.Position,
        callback: (node: MythicNode, range: vscode.Range) => vscode.ProviderResult<T>
    ) {
        const type = getFileType(document.uri) ?? noFileType;
        const link = findLinkAt(document.getText(), document.offsetAt(position), type);
        const node =
            link &&
            kindsOf(link)
                .map((kind) => nodeStore.getNode(kind, link.name))
                .find((found) => found !== undefined);
        if (!link || !node) {
            return undefined;
        }
        const range = new vscode.Range(
            document.positionAt(link.start),
            document.positionAt(link.end)
        );
        return callback(node, range);
    }
}

/** A file of MythicMobs with no file type: the global list says which keys hold lines. */
const noFileType: LinkFileType = { key: '', lineKeys: (lines) => keysOfLines(undefined, lines) };
