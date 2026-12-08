import * as vscode from 'vscode';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { generateFileCompletion } from '@common/schemas/resolution/schemaResolution';
import { fileTypeOf } from '@common/utils/vscodeValues';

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
                const schema = fileTypeOf(document)?.schema;
                if (!schema) {
                    return undefined;
                }
                return generateFileCompletion(document, position, context, schema);
            },
        },
        '\n'
    );
}
