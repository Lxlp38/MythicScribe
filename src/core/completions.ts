/**
 * What can be written here: the completions at an offset of a text, from the families of the place.
 * The rules of each family are in its own module; this one only routes to them.
 */
import type { CompletionItem } from 'vscode-languageserver-types';

import { commentTagCompletionsAt, lineCommentCompletionsAt } from './commentCompletions';
import { placeholderCompletionsAt } from './datasets/ScribePlaceholder';
import type { FileTypeInfo } from './fileType';
import {
    mechanicLineCompletionsAt,
    mechanicLineTriggerCharacters,
} from './mechanicLineCompletions';
import { schemaCompletionsAt } from './schemas/schemaCompletions';
import { isInComment, rowAt, rowStart } from './textPlaces';

/** What the editor knows of a request besides its text. */
export interface CompletionPlace {
    /** The document of the text: what a Schema takes from where it is asked is read from it. */
    uri?: string;
    /** The columns of one indent in the editor: 2 if not given. */
    indent?: number;
}

/** A request for completions, as `completionsAt` takes it. */
interface Request {
    text: string;
    offset: number;
    fileType: FileTypeInfo | undefined;
    trigger: string | undefined;
    place: CompletionPlace;
}

/** A family of completions: the characters whose typing asks it, and what it offers. */
interface Family {
    triggers: readonly string[];
    offer(request: Request): CompletionItem[] | undefined;
}

/**
 * A placeholder's segments, after its `<` or a `.` in it, outside comments: just typed, or the
 * last symbol before the cursor when the user asks.
 */
const placeholders: Family = {
    triggers: ['<', '.'],
    offer({ text, offset, trigger }) {
        const row = rowAt(text, offset);
        const column = offset - rowStart(text, offset);
        if (isInComment(row, column)) {
            return undefined;
        }
        const before = row.substring(0, column);
        const symbol =
            trigger === undefined ? (/([^\w:])[\w:]*$/.exec(before)?.[1] ?? '') : before.slice(-1);
        return ['<', '.'].includes(symbol) ? placeholderCompletionsAt(row, column) : undefined;
    },
};

/**
 * The rows of a Node: a place on a Mechanic line answers with its family; any other place with
 * the Schema's, after a line break or when the user asks.
 */
const rows: Family = {
    triggers: [...mechanicLineTriggerCharacters, '\n'],
    offer({ text, offset, fileType, trigger, place }) {
        const onLine = mechanicLineCompletionsAt(text, offset, fileType, trigger, place);
        if (onLine) {
            return onLine;
        }
        const schema = fileType?.schema;
        return schema && (trigger === undefined || trigger === '\n')
            ? schemaCompletionsAt(text, offset, schema, trigger, place)
            : undefined;
    },
};

/** The families, in the order their items come. */
const families: Family[] = [
    rows,
    placeholders,
    {
        triggers: ['@'],
        offer: ({ text, offset, fileType, trigger }) =>
            commentTagCompletionsAt(text, offset, fileType, trigger),
    },
    {
        triggers: [' ', ','],
        offer: ({ text, offset, fileType }) => lineCommentCompletionsAt(text, offset, fileType),
    },
];

/** Every character whose typing asks for completions. */
export const completionTriggerCharacters = [
    ...new Set(families.flatMap((family) => family.triggers)),
];

/**
 * The completions at an offset of a text of a file type, on the character typed last (`trigger`),
 * or when the user asked for them (`undefined`): the items of each family that the character
 * asks, or of all of them when the user asked. `undefined` where no family answers.
 */
export function completionsAt(
    text: string,
    offset: number,
    fileType: FileTypeInfo | undefined,
    trigger: string | undefined,
    place: CompletionPlace = {}
): CompletionItem[] | undefined {
    const request: Request = { text, offset, fileType, trigger, place };
    let items: CompletionItem[] | undefined;
    for (const family of families) {
        if (trigger !== undefined && !family.triggers.includes(trigger)) {
            continue;
        }
        const offered = family.offer(request);
        if (offered) {
            items = [...(items ?? []), ...offered];
        }
    }
    return items;
}
