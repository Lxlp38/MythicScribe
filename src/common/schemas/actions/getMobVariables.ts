import * as vscode from 'vscode';
import { getNodeFileType } from '@common/fileType';
import { MobMythicNode, MythicNode } from '@common/mythicnodes/MythicNode';
import { nodeStore, NodeStore } from '@common/mythicnodes/nodeStore';
import { NodeFileType, readNodes } from '@common/mythicnodes/readNodes';
import { Schema, SchemaContext, SchemaElementTypes } from '@common/objectInfos';

/**
 * The variables that a mob takes from its templates and does not set, as options. The mob is
 * the one of the document asked about, read from its text as it is now; the store gives it only
 * if that document does not define it. Its templates come from the store.
 */
export function getMobVariables(
    context?: SchemaContext,
    store: NodeStore = nodeStore,
    fileTypeOf: (uri: vscode.Uri) => NodeFileType | undefined = getNodeFileType
): Schema {
    const mob = context?.node;
    if (!mob) {
        return {};
    }
    const mobNode = mobInDocument(mob, context.document, fileTypeOf) ?? store.getNode('mob', mob);
    if (!(mobNode instanceof MobMythicNode)) {
        return {};
    }
    const variables = mobNode.missingVariables(store);

    const ret: Schema = {};
    variables.forEach((value) => {
        ret[value] = {
            type: SchemaElementTypes.STRING,
            description: `Variable for mob ${mob}`,
        };
    });
    return ret;
}

/** The mob of the name that the text of the document defines, if it is a file of mobs. */
function mobInDocument(
    mob: string,
    document: SchemaContext['document'],
    fileTypeOf: (uri: vscode.Uri) => NodeFileType | undefined
): MythicNode | undefined {
    const fileType = document && fileTypeOf(document.uri);
    if (!document || fileType?.registry !== 'mob') {
        return undefined;
    }
    return readNodes(document.text, fileType, document.uri).nodes.find(
        (node) => node.name.text === mob
    );
}
