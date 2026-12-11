import * as assert from 'assert';

import { devVersion } from '../../../scripts/devVersion';

// The version that CI stamps into a dev build's .vsix (docs/releasing.md, "Dev builds").
suite('The version of a dev build', () => {
    test('a version with a prerelease part gets the commit number after it', () => {
        assert.strictEqual(devVersion('1.7.9-dev', 701), '1.7.9-dev.701');
    });

    test('a release version gets -dev and the commit number', () => {
        assert.strictEqual(devVersion('1.7.9', 701), '1.7.9-dev.701');
    });

    // The merge commit of a pull request can have the commit number of a later build of master.
    test('a pull request build gets the number of the pull request last', () => {
        assert.strictEqual(devVersion('1.7.9-dev', 701, 57), '1.7.9-dev.701.pr57');
    });

    // The command line gives the numbers as text: a missing or broken one must not reach the .vsix.
    test('a number that is not a whole number above 0 is refused', () => {
        assert.throws(() => devVersion('1.7.9-dev', Number.NaN), /commit number/);
        assert.throws(() => devVersion('1.7.9-dev', 0), /commit number/);
        assert.throws(() => devVersion('1.7.9-dev', 701, 5.5), /pull request/);
    });
});
