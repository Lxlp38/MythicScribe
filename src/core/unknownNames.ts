/**
 * What the Findings of a name on a Mechanic line that no Dataset knows say: the words of each
 * Object type, and the known name that `unknown-name` suggests. `mythicnodes/readNodes.ts` finds
 * the names.
 */
import type { LineObjectKind } from '@core/mechanicLine';
import { lineCommentFor } from '@core/textPlaces';

/** Each Object type of a Mechanic line, in the words of the glossary. */
const objectTypeWords: Record<LineObjectKind, string> = {
    mechanic: 'mechanic',
    targeter: 'targeter',
    trigger: 'trigger',
    condition: 'condition',
    inlinecondition: 'inline condition',
    aigoal: 'AI goal',
    aitarget: 'AI target',
    consumeeffect: 'consume effect',
    auracomponent: 'aura component',
};

/** The words, as `A`, `A and B` or `A, B and C`. */
function listOf(words: string[]): string {
    return words.length < 2
        ? words.join('')
        : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** The message of `disabled-plugin-name`: the name, and the disabled plugins that know it. */
export function disabledPluginMessage(
    type: LineObjectKind,
    name: string,
    plugins: string[]
): string {
    return (
        `\`${name}\` is a ${objectTypeWords[type]} of ${listOf(plugins)}, which ` +
        `${plugins.length === 1 ? 'is' : 'are'} disabled in \`MythicScribe.enabledPlugins\`.`
    );
}

/** The message of `unknown-name`: the name, and the one known name near it, if one is. */
export function unknownNameMessage(type: LineObjectKind, name: string, known: string[]): string {
    const near = nearName(name, known);
    return [
        `Unknown ${objectTypeWords[type]} \`${name}\`.`,
        ...(near ? [`Did you mean \`${near}\`?`] : []),
        'If the name is right, add a Custom dataset that has it, set the Check to "off",',
        `or write \`${lineCommentFor('unknown-name')}\` above the line.`,
    ].join(' ');
}

/** The one known name that is one or two letters away from the name, case ignored, if one is. */
function nearName(name: string, known: string[]): string | undefined {
    const lowerName = name.toLowerCase();
    const near = new Map<string, string>();
    for (const other of known) {
        const lowerOther = other.toLowerCase();
        if (!near.has(lowerOther) && editDistance(lowerName, lowerOther, 2) <= 2) {
            near.set(lowerOther, other);
        }
    }
    return near.size === 1 ? [...near.values()][0] : undefined;
}

/**
 * The Levenshtein distance between two words, or more than `most` when it is more: words whose
 * lengths differ by more than `most` are not compared.
 */
function editDistance(a: string, b: string, most: number): number {
    if (Math.abs(a.length - b.length) > most) {
        return most + 1;
    }
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        for (let j = 1; j <= b.length; j++) {
            const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
            current.push(Math.min(previous[j] + 1, current[j - 1] + 1, substitution));
        }
        previous = current;
    }
    return previous[b.length];
}
