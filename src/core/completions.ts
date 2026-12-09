/**
 * What can be written here: the completions at an offset of a text, from the family of the place.
 * The rules of each family are in its own module; this one only routes to them.
 */
import type { CompletionItem } from 'vscode-languageserver-types';

import type { FileTypeInfo } from './fileType';
import { schemaCompletionsAt } from './schemas/schemaCompletions';

/** What the editor knows of a request besides its text. */
export interface CompletionPlace {
    /** The document of the text: what a Schema takes from where it is asked is read from it. */
    uri?: string;
    /** The columns of one indent in the editor: 2 if not given. */
    indent?: number;
}

/**
 * The completions at an offset of a text of a file type, on the character typed last (`trigger`),
 * or when the user asked for them (`undefined`). `undefined` where no family answers.
 */
export function completionsAt(
    text: string,
    offset: number,
    fileType: FileTypeInfo | undefined,
    trigger: string | undefined,
    place: CompletionPlace = {}
): CompletionItem[] | undefined {
    const schema = fileType?.schema;
    return schema && schemaCompletionsAt(text, offset, schema, trigger, place);
}
