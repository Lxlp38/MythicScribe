import * as assert from 'assert';

/** 50,000 blank rows: a regex whose `\s*` runs over rows from each of them takes seconds on it. */
export const blankRows = '\n'.repeat(50_000);

/** Fails unless the reading takes under 500 ms. */
export function assertQuick(read: () => unknown): void {
    const start = performance.now();
    read();
    const took = performance.now() - start;
    assert.ok(took < 500, `the reading took ${Math.round(took)} ms`);
}
