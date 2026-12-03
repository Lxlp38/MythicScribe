import { registryKey, Schema, SchemaElement, SchemaElementTypes } from '@common/objectInfos';
import { flattenYamlKeys, getDocumentKeys, pairYamlKeysWithSchema } from '@common/utils/yamlutils';

export interface SchemaLink {
    registry: registryKey;
    name: string;
    /** The option that names it. */
    option: string;
    /** Where it is in the body of the node. */
    line: number;
    start: number;
    end: number;
}

/** The Enums that also have Minecraft's own values, or that a line can hold instead. */
const mixedEnums = ['item', 'enchantment'];

function getRegistryOfEnum(identifier: string | undefined): registryKey | undefined {
    const name = identifier?.toLowerCase();
    if (name === 'mythicitem') {
        return 'item';
    }
    if (!name || mixedEnums.includes(name)) {
        return undefined;
    }
    return (registryKey as readonly string[]).includes(name) ? (name as registryKey) : undefined;
}

/** What the options of a node name, by the Enums in its Schema. */
export function findSchemaLinks(body: string, schema: Schema): SchemaLink[] {
    const lines = body.split('\n');
    // The key of the node itself is right before the body.
    const keys = getDocumentKeys('node:' + body);
    const links: SchemaLink[] = [];
    for (const { yamlKey, schemaElement } of flattenYamlKeys(
        pairYamlKeysWithSchema(keys, schema)
    )) {
        if (!schemaElement) {
            continue;
        }
        const { key, line } = yamlKey;
        const add = (registry: registryKey, word: Word, at: number) =>
            links.push({
                registry,
                name: word.text,
                option: key,
                line: at,
                start: word.start,
                end: word.start + word.text.length,
            });
        if (schemaElement.type !== SchemaElementTypes.LIST) {
            const value = lines[line].indexOf(':') + 1;
            findInValue(schemaElement, lines[line], value).forEach(([registry, word]) =>
                add(registry, word, line)
            );
            continue;
        }
        for (let i = line + 1; i < lines.length; i++) {
            const dash = lines[i].match(/^\s*-\s+/);
            if (dash) {
                findInListLine(schemaElement, lines[i], dash[0].length).forEach(
                    ([registry, word]) => add(registry, word, i)
                );
            } else if (lines[i].trim() !== '') {
                break;
            }
        }
    }
    return links;
}

interface Word {
    text: string;
    start: number;
}

/** The matches of `word` from a place in a line on. */
function findWords(line: string, from: number, word: RegExp): Word[] {
    return [...line.substring(from).matchAll(word)].map((match) => ({
        text: match[0],
        start: from + match.index,
    }));
}

const NAME = /^[\w-]+$/;

function findInValue(element: SchemaElement, line: string, from: number): [registryKey, Word][] {
    switch (element.type) {
        case SchemaElementTypes.ENUM:
            return pickNames(element.dataset, findWords(line, from, /[^\s'"]+/g).slice(0, 1));
        case SchemaElementTypes.CSV:
            return pickNames(element.dataset, findWords(line, from, /[^\s,'"]+/g));
        case SchemaElementTypes.ENTRY_LIST:
            return findInParts(element.entries, line, from);
        default:
            return [];
    }
}

function findInListLine(element: SchemaElement, line: string, from: number) {
    if (element.type !== SchemaElementTypes.LIST) {
        return [];
    }
    if (element.entries) {
        return findInParts(element.entries, line, from);
    }
    return pickNames(element.dataset, findWords(line, from, /[^\s'"]+/g).slice(0, 1));
}

function findInParts(parts: SchemaElement[], line: string, from: number): [registryKey, Word][] {
    // Spaces in the braces of a part do not end it.
    const words = findWords(line, from, /(?:\{[^}]*\}|[^\s{])+/g);
    return parts.flatMap((part, index) =>
        part.type === SchemaElementTypes.ENUM && words[index]
            ? pickNames(part.dataset, [words[index]])
            : []
    );
}

function pickNames(identifier: string | undefined, words: Word[]): [registryKey, Word][] {
    const registry = getRegistryOfEnum(identifier);
    if (!registry) {
        return [];
    }
    return words.filter(({ text }) => NAME.test(text)).map((word) => [registry, word]);
}
