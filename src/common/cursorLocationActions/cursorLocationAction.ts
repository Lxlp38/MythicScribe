import * as vscode from 'vscode';
import { getFileType } from '@core/fileType';
import { findLinkAt, isLink, kindsOf, LinkFileType } from '@core/links';
import { fromVsUri } from '@common/utils/vscodeValues';
import { nodeStore } from '@common/providers/nodeStoreProvider';

import { MythicMechanic, MythicAttribute } from '../../core/datasets/ScribeMechanic';
import { Schema, SchemaElement } from '../../core/objectInfos';
import { MythicNode } from '../../core/mythicnodes/MythicNode';
import { findElement } from '../../core/schemas/schemaElement';
import { keysOfLines, LinesOfKey, readMechanicLine } from '../../core/mechanicLine';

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
        const here = findElement(document.getText(), position.line, schema, {
            uri: fromVsUri(document.uri),
        });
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
     * On a Link: the Nodes it names, one per file that defines the name, and where the Link is.
     * The Link is found in the text on screen, the Nodes in the document store.
     */
    export function forNode<T>(
        document: vscode.TextDocument,
        position: vscode.Position,
        callback: (nodes: MythicNode[], range: vscode.Range) => vscode.ProviderResult<T>
    ) {
        const type = getFileType(fromVsUri(document.uri)) ?? noFileType;
        const found = findLinkAt(document.getText(), document.offsetAt(position), type);
        const link =
            found && isLink(found, (kind, name) => nodeStore.hasNode(kind, name))
                ? found
                : undefined;
        // A drop names the Nodes of its first kind that a file defines.
        const nodes =
            link &&
            kindsOf(link)
                .map((kind) => nodeStore.getNodes(kind, link.name))
                .find((found) => found.length > 0);
        if (!link || !nodes) {
            return undefined;
        }
        const range = new vscode.Range(
            document.positionAt(link.start),
            document.positionAt(link.end)
        );
        return callback(nodes, range);
    }
}

/** A file of MythicMobs with no file type: the global list says which keys hold lines. */
const noFileType: LinkFileType = { key: '', lineKeys: (lines) => keysOfLines(undefined, lines) };
