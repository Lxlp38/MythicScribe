import { Mechanic } from '@core/datasets/types/Mechanic';
import { readEnumText } from '@core/datasets/attributeValues';
import { extendsKnownRegistry } from '@core/datasets/ScribeMechanic';
import { URI } from 'vscode-uri';
import * as commentParser from 'comment-parser';

const options: Parameters<typeof commentParser.parse>[1] = {};

const CommentTags = ['plugin', 'param', 'link', 'id', 'extend', 'author', 'mechanic'] as const;
export type CommentTags = (typeof CommentTags)[number];

export function getMechanicFromComment(
    comment: string,
    node: { name: string; documentUri: string }
): Mechanic | undefined {
    const parsed = parseComments(comment);
    if (!parsed) {
        return undefined;
    }
    const tags: Record<CommentTags, commentParser.Spec[]> = {
        plugin: [],
        param: [],
        link: [],
        id: [],
        extend: [],
        author: [],
        mechanic: [],
    };

    for (const tag of parsed.tags) {
        if (tags.hasOwnProperty(tag.tag) && (CommentTags as readonly string[]).includes(tag.tag)) {
            tags[tag.tag as CommentTags].push(tag);
        }
    }

    return {
        class: tags.id[0]?.name || 'λ' + node.name,
        name: ['skill:' + node.name],
        plugin:
            tags.plugin[0]?.name ||
            'Local Skill at [' +
                URI.parse(node.documentUri).fsPath.replaceAll('\\', '/').split('/').pop() +
                '](' +
                node.documentUri +
                ')',
        author: tags.author.map((authorTag) => authorTag.name).join(', ') || undefined,
        description: parsed.description.replace(/^\-/, '').trim() || '',
        extends: extendOf(tags.extend[0]?.name),
        attributes: tags.param.map((paramTag) => {
            return {
                name: [paramTag.name],
                description: paramTag.description,
                default_value: paramTag.default || '',
                ...readEnumText(paramTag.type),
                codeType: 'String',
            };
        }),
        link: tags.link[0]?.name || '',
    };
}

/** What `@extend` names, unless it names a registry that does not exist: then it extends nothing. */
function extendOf(parent: string | undefined): string | undefined {
    return parent && extendsKnownRegistry(parent) ? parent : undefined;
}

function parseComments(source: string) {
    const comment =
        '/**\n' +
        source
            .split('\n')
            .map((line) => ' * ' + line)
            .join('\n') +
        '\n**/';
    const parsed = commentParser.parse(comment, options);
    if (parsed.length > 0) {
        return parsed[0];
    }
    return undefined;
}

// function stringifyComments(block: commentParser.Block) {
//     const unparsed = commentParser.stringify(block);
//     const lines = unparsed.split('\n');
//     // Remove the starting /** and ending */
//     if (lines.length >= 2) {
//         lines.shift();
//         lines.pop();
//     }
//     // Remove leading " * " from each line
//     const cleanedLines = lines
//         .map((line) => {
//             if (line.startsWith(' * ')) {
//                 return line.substring(3);
//             } else if (line.startsWith(' *')) {
//                 return line.substring(2);
//             } else {
//                 return line;
//             }
//         })
//         // And add '#' at the start of each line
//         .map((line) => '#' + line);
//     return cleanedLines.join('\n');
// }
