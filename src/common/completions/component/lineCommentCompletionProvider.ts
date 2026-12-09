import * as vscode from 'vscode';
import { Check, checkDescriptions } from '@core/packageData';
import { lineCommentNameAt } from '@core/textPlaces';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { fileTypeOf } from '@common/utils/vscodeValues';

/**
 * The names of the Checks after `# mythicscribe-disable-next-line ` and after each comma or blank
 * that follows a name, in a file whose file type has Nodes. A name the comment gives already is
 * not offered again.
 */
export function lineCommentCompletionProvider(): vscode.Disposable {
    return mythicLanguages.registerCompletionItemProvider(
        {
            provideCompletionItems(document, position) {
                if (!fileTypeOf(document)?.registry) {
                    return undefined;
                }
                const row = document.lineAt(position.line).text;
                const name = lineCommentNameAt(row, position.character);
                if (!name) {
                    return undefined;
                }
                const range = new vscode.Range(
                    position.line,
                    name.start,
                    position.line,
                    position.character
                );
                return Check.filter((check) => !name.others.includes(check)).map((check) => {
                    const item = new vscode.CompletionItem(check, vscode.CompletionItemKind.Value);
                    item.documentation = new vscode.MarkdownString(checkDescriptions[check]);
                    item.range = range;
                    return item;
                });
            },
        },
        ' ',
        ','
    );
}
