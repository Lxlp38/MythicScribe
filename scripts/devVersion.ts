// The version that CI stamps into the .vsix of a dev build, from package.json's version and the
// commit number: how dev builds are published is in docs/releasing.md ("Dev builds").
//
//     tsx ./scripts/devVersion.ts <commit number> [pull request number]
//
// prints the version, and changes no file.
import * as fs from 'fs';
import * as path from 'path';

function checkWholeNumber(value: number, what: string): void {
    if (!Number.isInteger(value) || value < 1) {
        throw new Error(`The ${what} must be a whole number above 0, not ${value}`);
    }
}

/**
 * The version of a dev build: `version` with the commit number after it, as a part of its
 * prerelease part, which a release version gets as `-dev`. A pull request build adds
 * `.pr<number>` last, as its merge commit can have the commit number of a later build of master.
 */
export function devVersion(version: string, commitNumber: number, pullRequest?: number): string {
    checkWholeNumber(commitNumber, 'commit number');
    if (pullRequest !== undefined) {
        checkWholeNumber(pullRequest, 'pull request number');
    }
    const prerelease = version.includes('-') ? version : `${version}-dev`;
    const pr = pullRequest === undefined ? '' : `.pr${pullRequest}`;
    return `${prerelease}.${commitNumber}${pr}`;
}

if (require.main === module) {
    const [commitNumber, pullRequest] = process.argv.slice(2);
    const packageJson = path.resolve(__dirname, '..', 'package.json');
    const { version } = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
    try {
        console.log(
            devVersion(
                version,
                Number(commitNumber),
                pullRequest === undefined ? undefined : Number(pullRequest)
            )
        );
    } catch (error) {
        console.error((error as Error).message);
        process.exit(1);
    }
}
