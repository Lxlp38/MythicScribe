/**
 * When the Findings show: at once, but while the user types only when they pause, so that a
 * half-typed name does not flash as a Link that names nothing, here and in every document that
 * links to it.
 */
import type { ShownFinding } from '@core/checks';

import type { FindingsReport } from './nodeStore';

/** How long after the last edit the held Findings show, in milliseconds. */
const PAUSE = 300;

/** Sends Findings on to `target`, and holds them from an edit until no other came for a pause. */
export class HeldFindings implements FindingsReport {
    /** The last Findings of each document that wait for the pause, by URI. */
    private readonly held = new Map<string, ShownFinding[]>();
    /** What ends the hold: none while Findings show at once. */
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(
        private readonly target: FindingsReport,
        private readonly pause = PAUSE
    ) {}

    /** Holds the Findings that come from now on, and those held already, for a whole pause. */
    hold(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.release(), this.pause);
    }

    /** Shows the held Findings now, and those that come next at once. */
    release(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
        for (const [uri, findings] of this.held) {
            this.target.report(uri, findings);
        }
        this.held.clear();
    }

    report(uri: string, findings: ShownFinding[]): void {
        if (this.timer === undefined) {
            this.target.report(uri, findings);
        } else {
            this.held.set(uri, findings);
        }
    }

    forget(uri: string): void {
        this.held.delete(uri);
        this.target.forget(uri);
    }

    /**
     * Takes away every Finding, and ends the hold: what a new set of Datasets reads again shows at
     * once, or the Problems panel would stay empty until the pause.
     */
    forgetAll(): void {
        this.held.clear();
        this.release();
        this.target.forgetAll();
    }
}
