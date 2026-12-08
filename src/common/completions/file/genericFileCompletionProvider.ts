import * as vscode from 'vscode';
import { getFileType } from '@common/fileType';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { generateFileCompletion } from '@common/schemas/resolution/schemaResolution';
import { fromVsUri } from '@common/utils/vscodeValues';

/** The options of the Schema of the document's file type. */
export function genericFileCompletionProvider() {
    return mythicLanguages.registerCompletionItemProvider(
        {
            async provideCompletionItems(
                document: vscode.TextDocument,
                position: vscode.Position,
                _token: vscode.CancellationToken,
                context: vscode.CompletionContext
            ) {
                const schema = getFileType(fromVsUri(document.uri))?.schema;
                if (!schema) {
                    return undefined;
                }
                return generateFileCompletion(document, position, context, schema);
            },
        },
        '\n'
    );
}
