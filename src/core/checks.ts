/**
 * The Checks: which kinds of Finding there are, at which level the settings show each, and which
 * a line comment silences. Their names and levels are listed in `packageData.ts`, from which
 * `pnpm run scripts` writes the `MythicScribe.checks` setting. The core drops the Findings of a
 * Check that is off; a front end turns the level of the others into a severity of its own.
 */
import type { Range } from 'vscode-languageserver-types';

import { Check, type CheckLevel } from './packageData';
import { getSettings } from './settings';
import { lineComments } from './textPlaces';

/** Something wrong in a file, found by one of the Checks. */
export interface Finding {
    check: Check;
    range: Range;
    message: string;
}

/** A level that shows a Finding: any but `off`. */
export type ShownLevel = Exclude<CheckLevel, 'off'>;

/** A Finding of a Check that is on, with the level that the settings give its Check. */
export type ShownFinding = Finding & { level: ShownLevel };

/** The Checks that the line comments of a file silence, by row. */
export type SilencedRows = ReadonlyMap<number, ReadonlySet<Check>>;

/**
 * The Checks that the line comments of a text silence on each row they cover. A comment with no
 * name silences every Check; a name that is no Check is ignored.
 */
export function silencedRows(text: string): SilencedRows {
    const silenced = new Map<number, Set<Check>>();
    for (const { names, first, last } of lineComments(text)) {
        const checks = names.length === 0 ? Check : Check.filter((check) => names.includes(check));
        for (let row = first; row <= last; row++) {
            const set = silenced.get(row) ?? new Set<Check>();
            checks.forEach((check) => set.add(check));
            silenced.set(row, set);
        }
    }
    return silenced;
}

/**
 * The Findings of the Checks that are on, each with the level that the settings give it now, but
 * those that a line comment silences on the row where they start.
 */
export function shownFindings(
    findings: readonly Finding[],
    silenced: SilencedRows = new Map()
): ShownFinding[] {
    return findings.flatMap((finding) => {
        const level = getSettings().checkLevel(finding.check);
        const isSilenced = silenced.get(finding.range.start.line)?.has(finding.check);
        return level === 'off' || isSilenced ? [] : [{ ...finding, level }];
    });
}
