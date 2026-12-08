import * as vscode from 'vscode';
import type { Position } from 'vscode-languageserver-types';
import { toVsPosition } from '@common/utils/vscodeValues';

/**
 * Writes a comment that documents the parameters of a metaskill at the position, in the active
 * editor. The CodeLens of a `createMetaskillDocumentation` mark runs it.
 */
export function createDocumentationFromSkillParameters(parameters: string[], position: Position) {
    let doc = '@mechanic  ';
    doc += '\nDescribe the metaskill here.  \n';
    doc += '\n';
    for (const param of parameters) {
        doc += `@param {ParameterType} ${param} - Description of what ${param} does  \n`;
    }
    doc += '\n';
    doc += '@author YourName  \n';
    doc += '@plugin YourPluginName  \n';
    doc += '@link http://example.com  ';

    doc = doc
        .split('\n')
        .map((line) => '# ' + line)
        .join('\n');
    doc += '\n';

    const editor = vscode.window.activeTextEditor;
    if (editor) {
        editor.edit((editBuilder) => {
            editBuilder.insert(toVsPosition(position), doc);
        });
    }

    return doc;
}
