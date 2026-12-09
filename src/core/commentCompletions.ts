/**
 * What can be written in a comment: the tags of the comment that describes a metaskill, and the
 * names of the Checks in a line comment.
 */
import {
    type CompletionItem,
    CompletionItemKind,
    InsertTextFormat,
    MarkupKind,
} from 'vscode-languageserver-types';
import { getScribeEnumHandler } from '@core/datasets/ScribeEnum';
import { ScribeMechanicHandler } from '@core/datasets/ScribeMechanic';
import type { FileTypeInfo } from '@core/fileType';
import type { CommentTags } from '@core/mythicnodes/comment-parser/comment-parser';
import { Check, checkDescriptions } from '@core/packageData';
import { lineCommentNameAt, rangesOf, rowAt, rowStart, startsComment } from '@core/textPlaces';

/** What the completions say of a tag, and the snippet that writes it, if not the tag alone. */
const commentTags: Record<
    CommentTags,
    { description: string; documentation?: string; snippet?: () => string; hidden?: boolean }
> = {
    plugin: {
        description: 'The plugin this mechanic belongs to',
    },
    param: {
        description: 'A skill parameter of the MetaSkill',
        documentation:
            'paramType can be any single enum identifier or a comma-separated list of values.',
        snippet: () =>
            'param {${1|Comma-Separated list of values,' +
            getScribeEnumHandler().getEnumList().join(',') +
            '|}} ${2:paramName} - ${3:description}',
    },
    link: {
        description: 'The reference link for the source of this MetaSkill',
    },
    id: {
        description: 'The internal name of the MetaSkill',
        hidden: true,
    },
    extend: {
        description: 'The MetaSkill/Mechanic this one extends, inheriting all of its parameters',
        snippet: () =>
            'extend ${1|' +
            ScribeMechanicHandler.registry.mechanic.mechanicClasses.join(',') +
            '|}',
    },
    author: {
        description: 'The author(s) of this MetaSkill',
    },
    mechanic: {
        description:
            'The flag to identify the comment block following it as a MetaSkill definition',
    },
};

/** The symbol before the end of a text: its last character that is no word character or `:`. */
function symbolBefore(before: string): string {
    return /([^\w:])[\w:]*$/.exec(before)?.[1] ?? '';
}

/**
 * The tags of a metaskill's comment, after `# @` at the start of a row of a metaskill file: just
 * typed, or before the cursor when the user asks.
 */
export function commentTagCompletionsAt(
    text: string,
    offset: number,
    fileType: FileTypeInfo | undefined,
    trigger: string | undefined
): CompletionItem[] | undefined {
    const before = text.substring(rowStart(text, offset), offset);
    if (fileType?.key !== 'metaskill' || !startsComment(before, 0) || before.length !== 3) {
        return undefined;
    }
    const symbol = trigger === undefined ? symbolBefore(before) : before.slice(-1);
    if (symbol !== '@') {
        return undefined;
    }
    return Object.entries(commentTags)
        .filter(([, tag]) => !tag.hidden)
        .map(([name, tag]) => ({
            label: name,
            kind: CompletionItemKind.Field,
            detail: tag.description,
            ...(tag.documentation && {
                documentation: { kind: MarkupKind.Markdown, value: tag.documentation },
            }),
            insertText: tag.snippet ? tag.snippet() : `${name} $0`,
            insertTextFormat: InsertTextFormat.Snippet,
        }));
}

/**
 * The names of the Checks after `# mythicscribe-disable-next-line ` and after each comma or blank
 * that follows a name, in a file whose file type has Nodes. A name the comment gives already is
 * not offered again. Each replaces the name typed so far.
 */
export function lineCommentCompletionsAt(
    text: string,
    offset: number,
    fileType: FileTypeInfo | undefined
): CompletionItem[] | undefined {
    if (!fileType?.registry) {
        return undefined;
    }
    const start = rowStart(text, offset);
    const name = lineCommentNameAt(rowAt(text, offset), offset - start);
    if (!name) {
        return undefined;
    }
    const range = rangesOf(text)(start + name.start, offset);
    return Check.filter((check) => !name.others.includes(check)).map((check) => ({
        label: check,
        kind: CompletionItemKind.Value,
        documentation: { kind: MarkupKind.Markdown, value: checkDescriptions[check] },
        textEdit: { range, newText: check },
    }));
}
