import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { toVsRange, toVsUri } from '@common/utils/vscodeValues';

import { MythicNode } from '../../../core/mythicnodes/MythicNode';
import { CursorLocationAction } from '../cursorLocationAction';

export function definitionProvider() {
    return mythicLanguages.registerDefinitionProvider({
        provideDefinition(document, position): vscode.ProviderResult<vscode.LocationLink[]> {
            return CursorLocationAction.forNode(document, position, definitionCallback);
        },
    });
}

/** Each Node that the Link names: two files can define the same name. */
function definitionCallback(
    nodes: MythicNode[],
    range: vscode.Range
): vscode.ProviderResult<vscode.LocationLink[]> {
    return nodes.map((node) => ({
        originSelectionRange: range,
        targetUri: toVsUri(node.uri),
        targetRange: toVsRange(node.name.range),
        targetSelectionRange: toVsRange(node.name.range),
    }));
}
