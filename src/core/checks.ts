/**
 * The Checks: which kinds of Finding there are, and at which level the settings show each. Their
 * names and levels are listed in `packageData.ts`, from which `pnpm run scripts` writes the
 * `MythicScribe.checks` setting. The core drops the Findings of a Check that is off; a front end
 * turns the level of the others into a severity of its own.
 */
import type { Finding } from './mythicnodes/readNodes';
import type { CheckLevel } from './packageData';
import { getSettings } from './settings';

/** A level that shows a Finding: any but `off`. */
export type ShownLevel = Exclude<CheckLevel, 'off'>;

/** A Finding of a Check that is on, with the level that the settings give its Check. */
export type ShownFinding = Finding & { level: ShownLevel };

/** The Findings of the Checks that are on, each with the level that the settings give it now. */
export function shownFindings(findings: readonly Finding[]): ShownFinding[] {
    return findings.flatMap((finding) => {
        const level = getSettings().checkLevel(finding.check);
        return level === 'off' ? [] : [{ ...finding, level }];
    });
}
