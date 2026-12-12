import * as assert from 'assert';

import * as sinon from 'sinon';

import type { ShownFinding } from '../../../src/core/checks';
import { HeldFindings } from '../../../src/core/mythicnodes/heldFindings';

const FILE = 'file:///w/MythicMobs/Mobs/a.yml';
const OTHER = 'file:///w/MythicMobs/Mobs/b.yml';

/** A Finding that says `message`. */
function finding(message: string): ShownFinding {
    const at = { line: 0, character: 0 };
    return { check: 'missing-node', level: 'warning', range: { start: at, end: at }, message };
}

// Half-typed names must not flash in the Problems panel: the Findings wait for a pause.
suite('The Findings held while the user types', () => {
    let clock: sinon.SinonFakeTimers;
    /** What the Problems panel shows, by URI. */
    let shown: Map<string, string[]>;
    let held: HeldFindings;

    setup(() => {
        clock = sinon.useFakeTimers();
        shown = new Map();
        held = new HeldFindings(
            {
                report: (uri, findings) =>
                    shown.set(
                        uri,
                        findings.map(({ message }) => message)
                    ),
                forget: (uri) => shown.delete(uri),
                forgetAll: () => shown.clear(),
            },
            300
        );
    });

    teardown(() => clock.restore());

    test('with no edit, Findings show at once', () => {
        held.report(FILE, [finding('A')]);
        assert.deepStrictEqual([...shown], [[FILE, ['A']]]);
    });

    test('after an edit, only the last Findings of each document show, at the pause', () => {
        held.hold();
        held.report(FILE, [finding('F')]);
        held.report(OTHER, [finding('other')]);
        held.report(FILE, [finding('Fi')]);
        clock.tick(299);
        assert.deepStrictEqual([...shown], []);

        clock.tick(1);
        assert.deepStrictEqual(Object.fromEntries(shown), { [FILE]: ['Fi'], [OTHER]: ['other'] });
    });

    test('each edit starts the wait again', () => {
        held.hold();
        held.report(FILE, [finding('F')]);
        clock.tick(200);
        held.hold();
        held.report(FILE, [finding('Fi')]);
        clock.tick(200);
        assert.deepStrictEqual([...shown], []);

        clock.tick(100);
        assert.deepStrictEqual([...shown], [[FILE, ['Fi']]]);
    });

    test('release shows the held Findings at once, and the next ones too', () => {
        held.hold();
        held.report(FILE, [finding('A')]);
        held.release();
        assert.deepStrictEqual([...shown], [[FILE, ['A']]]);

        held.report(FILE, [finding('B')]);
        assert.deepStrictEqual([...shown], [[FILE, ['B']]]);
    });

    test('a document forgotten loses its Findings at once, the held ones too', () => {
        held.report(FILE, [finding('old')]);
        held.hold();
        held.report(FILE, [finding('new')]);
        held.forget(FILE);
        assert.deepStrictEqual([...shown], []);

        clock.tick(300);
        assert.deepStrictEqual([...shown], []);
    });

    test('forgetting every document drops the held Findings', () => {
        held.report(OTHER, [finding('old')]);
        held.hold();
        held.report(FILE, [finding('new')]);
        held.forgetAll();
        clock.tick(300);
        assert.deepStrictEqual([...shown], []);
    });

    test('once every document is forgotten, as for a new set of Datasets, the Findings read again show at once', () => {
        held.hold();
        held.forgetAll();
        held.report(FILE, [finding('read again')]);

        assert.deepStrictEqual([...shown], [[FILE, ['read again']]]);
    });
});
