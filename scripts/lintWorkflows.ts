/* eslint-disable no-console */
// Runs the `workflows` job of ci.yml on this machine: actionlint and zizmor, at the versions and
// settings ci.yml gives them, through Docker. Neither tool needs to be installed.
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { parse } from 'yaml';

interface Step {
    name?: string;
    uses?: string;
    env?: Record<string, string>;
    with?: Record<string, string | boolean>;
}

const root = path.resolve(__dirname, '..');
const workflowsDir = path.join(root, '.github', 'workflows');
const ci = parse(fs.readFileSync(path.join(workflowsDir, 'ci.yml'), 'utf8'));
const steps: Step[] = ci.jobs.workflows.steps;

const actionlintVersion = steps.find((step) => step.name === 'Run actionlint')?.env?.VERSION;
const zizmorStep = steps.find((step) => step.uses?.startsWith('zizmorcore/zizmor-action@'));
const zizmorVersion = zizmorStep?.with?.version;
const minSeverity = zizmorStep?.with?.['min-severity'];
if (!actionlintVersion || !zizmorVersion || !minSeverity) {
    console.error(
        'ci.yml: the workflows job has no actionlint VERSION, or no zizmor version and min-severity.'
    );
    process.exit(1);
}

function dockerRun(image: string, args: string[]): boolean {
    console.log(`--- ${image}`);
    const result = spawnSync(
        'docker',
        ['run', '--rm', '-v', `${root}:/repo`, '-w', '/repo', image, ...args],
        { stdio: 'inherit' }
    );
    return result.status === 0;
}

// Named one by one: actionlint looks for a `.git` folder to find the workflows, and a worktree has a `.git` file.
const workflows = fs
    .readdirSync(workflowsDir)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => `.github/workflows/${name}`);

const results = [
    dockerRun(`rhysd/actionlint:${actionlintVersion}`, ['-color', ...workflows]),
    dockerRun(`ghcr.io/zizmorcore/zizmor:${zizmorVersion}`, [
        '--offline',
        `--min-severity=${minSeverity}`,
        '.github/',
    ]),
];
process.exit(results.every(Boolean) ? 0 : 1);
