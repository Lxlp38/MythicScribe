import * as vscode from 'vscode';
import { schemaCompletionsAt } from '@core/schemas/schemaCompletions';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import {
    editorIndent,
    fileTypeOf,
    fromVsUri,
    toVsCompletionItem,
} from '@common/utils/vscodeValues';

/**
 * The options of the Schema of the document's file type, and the values that go after them. Until
 * one provider answers for every family, it asks only the Schema's, so that no item shows twice.
 */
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
                return (
                    schema &&
                    schemaCompletionsAt(
                        document.getText(),
                        document.offsetAt(position),
                        schema,
                        context.triggerCharacter,
                        { uri: fromVsUri(document.uri), indent: editorIndent() }
                    )?.map(toVsCompletionItem)
                );
            },
        },
        '\n'
    );
}
