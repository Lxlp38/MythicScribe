// Times the start of the extension on a folder of config files: its activation, its Dataset load
// and each step of its scan of the workspace, read from the scan's time report in the debug log.
// `pnpm run bench:scan` builds dist/ first, then runs this. Each run starts the VS Code that the
// tests downloaded, in a fresh profile that it deletes afterwards, and the bench prints the
// median, min and max of all runs.
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Writable } from 'stream';

import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron';
import * as esbuild from 'esbuild';

import { messageOf } from '../messageOf';
import type { HostResult } from './scanHost';

const USAGE = 'Usage: pnpm run bench:scan -- <folder> [--runs N] [--force]';

const root = path.resolve(__dirname, '../..');

interface Options {
    workspace: string;
    runs: number;
    /** Measures even while another VS Code test instance runs. */
    force: boolean;
}

function parseArgs(args: string[]): Options {
    let runs = 5;
    let force = false;
    const folders: string[] = [];
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === '--force') {
            force = true;
        } else if (arg === '--runs') {
            runs = Number(args[++i]);
        } else if (arg.startsWith('--runs=')) {
            runs = Number(arg.slice('--runs='.length));
        } else if (arg !== '--') {
            folders.push(arg);
        }
    }
    if (folders.length !== 1 || !Number.isInteger(runs) || runs < 1) {
        throw new Error(USAGE);
    }
    const workspace = path.resolve(folders[0]);
    if (!fs.statSync(workspace, { throwIfNoEntry: false })?.isDirectory()) {
        throw new Error(`Not a folder: ${workspace}`);
    }
    return { workspace, runs, force };
}

/**
 * The newest VS Code in the folder where the tests download it. The bench downloads none: with a
 * version that is already there, downloadAndUnzipVSCode only names its executable.
 */
async function findVsCode(cachePath: string): Promise<{ executable: string; version: string }> {
    const installs = (fs.existsSync(cachePath) ? fs.readdirSync(cachePath) : [])
        .map((name) => /^vscode-(.+)-(\d+)\.(\d+)\.(\d+)$/.exec(name))
        .filter((match) => match !== null)
        .filter(
            ([name, platform]) =>
                platform.startsWith(process.platform) &&
                fs.existsSync(path.join(cachePath, name, 'is-complete'))
        )
        .sort(
            (a, b) =>
                Number(b[2]) - Number(a[2]) ||
                Number(b[3]) - Number(a[3]) ||
                Number(b[4]) - Number(a[4])
        );
    if (installs.length === 0) {
        throw new Error(
            `No VS Code in ${cachePath}. Run \`pnpm test\` once to download it, or set VSCODE_TEST_CACHE to a folder that has one.`
        );
    }
    const [, platform, major, minor, patch] = installs[0];
    const version = `${major}.${minor}.${patch}`;
    const executable = await downloadAndUnzipVSCode({ cachePath, platform, version });
    return { executable, version };
}

interface RunningProcess {
    pid: string;
    executable: string;
    commandLine: string;
}

// Called by their full path, not looked up on the PATH, which anyone may have changed.
const POWERSHELL = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
);
const PS = '/bin/ps';

/** The processes running now. On Windows, only those of VS Code and Node, the ones looked for. */
function listProcesses(): RunningProcess[] {
    if (process.platform === 'win32') {
        const listed = spawnSync(
            POWERSHELL,
            [
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                `Get-CimInstance Win32_Process -Filter "Name='Code.exe' OR Name='node.exe'" | ForEach-Object { "$($_.ProcessId)\`t$($_.ExecutablePath)\`t$($_.CommandLine)" }`,
            ],
            { encoding: 'utf8' }
        );
        return listed.stdout
            .split(/\r?\n/)
            .filter((line) => line.trim() !== '')
            .map((line) => {
                const [pid, executable = '', ...commandLine] = line.split('\t');
                return { pid: pid.trim(), executable, commandLine: commandLine.join('\t') };
            });
    }
    const listed = spawnSync(PS, ['-eo', 'pid=,args='], { encoding: 'utf8' });
    return listed.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== '')
        .map((line) => {
            const [pid, executable = ''] = line.split(/\s+/, 2);
            return { pid, executable, commandLine: line.slice(pid.length).trim() };
        });
}

/** A path compared without its case or the direction of its slashes. */
const comparable = (text: string) => text.replace(/\\/g, '/').toLowerCase();

/**
 * The processes of VS Code test instances running now, as `pid command line` lines: a VS Code
 * from a `.vscode-test` folder or from the cache, or the Node that serves VS Code for the Web to
 * a test run (`@vscode/test-web`, or `pnpm run test:web`). The processes of the bench's own runs
 * whose command lines name its temp folder are left out.
 */
function runningTestInstances(cachePath: string, ownFolder: string): string[] {
    const cache = `${comparable(path.resolve(cachePath))}/`;
    const own = comparable(ownFolder);
    return listProcesses()
        .filter(({ executable, commandLine }) => {
            const exe = comparable(executable);
            const line = comparable(commandLine);
            if (line.includes(own)) {
                return false;
            }
            if (exe.includes('/.vscode-test/') || exe.startsWith(cache)) {
                return true;
            }
            return (
                /(^|\/)node(\.exe)?$/.test(exe) &&
                (/vscode-test-web|@vscode\/test-web|test\/web\/runtests/.test(line) ||
                    line.includes(cache))
            );
        })
        .map(({ pid, executable, commandLine }) => `${pid} ${commandLine || executable}`);
}

/**
 * How long the bench waits for the other VS Code test instances to end before it stops. On
 * Windows the children of a run's VS Code can outlive it for a moment, and the command line of
 * its file watcher does not name the bench's temp folder.
 */
const ALONE_WAIT_MS = 10_000;

/** Stops, or with --force warns, when another VS Code test instance would share the machine. */
async function checkAlone(cachePath: string, ownFolder: string, force: boolean): Promise<void> {
    const deadline = Date.now() + ALONE_WAIT_MS;
    let others = runningTestInstances(cachePath, ownFolder);
    while (others.length > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        others = runningTestInstances(cachePath, ownFolder);
    }
    if (others.length === 0) {
        return;
    }
    const message = [
        '',
        '!!! Another VS Code test instance is running on this machine. Last time, a parallel test',
        '!!! run doubled the timings. Its processes:',
        ...others.slice(0, 5).map((line) => `!!!   ${line}`),
        ...(others.length > 5 ? [`!!!   and ${others.length - 5} more`] : []),
        '',
    ].join('\n');
    if (!force) {
        throw new Error(`${message}\nWait for it to end, or pass --force to measure anyway.`);
    }
    console.warn(`${message}--force: measuring anyway.\n`);
}

/** Deletes a folder that VS Code may still hold for a moment after it exits. */
function removeFolder(folder: string): void {
    try {
        fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
    } catch (error) {
        console.warn(`Could not delete ${folder}: ${messageOf(error)}`);
    }
}

/** Starts VS Code on the workspace once, in a fresh profile, and returns what the host wrote. */
async function runOnce(
    executable: string,
    hostScript: string,
    runFolder: string,
    workspace: string
): Promise<HostResult> {
    const userData = path.join(runFolder, 'user-data');
    fs.mkdirSync(path.join(userData, 'User'), { recursive: true });
    // Local: no download of newer Datasets in the background during the scan.
    fs.writeFileSync(
        path.join(userData, 'User', 'settings.json'),
        JSON.stringify({ 'MythicScribe.logLevel': 'debug', 'MythicScribe.datasetSource': 'Local' })
    );
    const out = path.join(runFolder, 'result.json');
    // VS Code prints many unrelated lines: kept, and shown only if the run fails.
    const output: string[] = [];
    const sink = new Writable({
        write(chunk, _encoding, done) {
            output.push(String(chunk));
            done();
        },
    });
    try {
        await runTests({
            vscodeExecutablePath: executable,
            extensionDevelopmentPath: root,
            extensionTestsPath: hostScript,
            launchArgs: [
                workspace,
                '--disable-extensions',
                `--user-data-dir=${userData}`,
                `--extensions-dir=${path.join(runFolder, 'extensions')}`,
            ],
            extensionTestsEnv: { BENCH_OUT: out, BENCH_LOGS: path.join(userData, 'logs') },
            stdout: sink,
            stderr: sink,
        });
    } catch (error) {
        process.stderr.write(output.join(''));
        throw error;
    }
    return JSON.parse(fs.readFileSync(out, 'utf8')) as HostResult;
}

/** A number that a line of the log gives, or none when no line matches. */
function fromLog(log: string[], pattern: RegExp, group = 1): number | undefined {
    for (const line of log) {
        const match = pattern.exec(line);
        if (match) {
            return Number(match[group]);
        }
    }
    return undefined;
}

/** The timed steps of a start, in ms, in the order they happen. */
const STEPS: [string, (result: HostResult) => number | undefined][] = [
    ['activation', (result) => result.activateMs],
    ['Datasets load', ({ log }) => fromLog(log, /Loaded the Datasets in (\d+) ms/)],
    ['findFiles', ({ log }) => fromLog(log, /Document Find Time: (\d+) ms/)],
    ['filter to files of Nodes', ({ log }) => fromLog(log, /Document Filter Time: (\d+) ms/)],
    ['read', ({ log }) => fromLog(log, /Document Read Time: (\d+) ms/)],
    ['store the Nodes', ({ log }) => fromLog(log, /Document Scan Time: (\d+) ms/)],
    ['scan, in all', ({ log }) => fromLog(log, /Total Time for File Parsing: (\d+) ms/)],
    ['activation to end of scan', (result) => result.scanDoneMs],
];

/** What a run found, which should not change between runs. */
function countsOf({ log }: HostResult): string {
    const count = (pattern: RegExp) => fromLog(log, pattern) ?? '?';
    const found = count(/Found (\d+) files/);
    const nodeFiles = count(/Found \d+ files, (\d+) of them/);
    const read = count(/Read (\d+) files/);
    const nodes = count(/The store holds (\d+) Nodes/);
    return `${found} files found, ${nodeFiles} files of Nodes, ${read} read, ${nodes} Nodes`;
}

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function printTable(results: HostResult[]): void {
    const width = Math.max(...STEPS.map(([name]) => name.length));
    const cell = (value: number) => String(Math.round(value)).padStart(7);
    console.log(
        `\n${'ms'.padEnd(width)} ${'median'.padStart(7)} ${'min'.padStart(7)} ${'max'.padStart(7)}`
    );
    for (const [name, timeOf] of STEPS) {
        const values = results.map(timeOf).filter((value) => value !== undefined);
        if (values.length < results.length) {
            console.log(`${name.padEnd(width)}     (not in the log)`);
            continue;
        }
        console.log(
            `${name.padEnd(width)} ${cell(median(values))} ${cell(Math.min(...values))} ${cell(Math.max(...values))}`
        );
    }
}

async function main(): Promise<void> {
    const { workspace, runs, force } = parseArgs(process.argv.slice(2));
    const cachePath = path.resolve(
        process.env.VSCODE_TEST_CACHE || path.join(root, '.vscode-test')
    );
    const { executable, version } = await findVsCode(cachePath);

    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-bench-'));
    try {
        const hostScript = path.join(temp, 'scanHost.js');
        await esbuild.build({
            entryPoints: [path.join(__dirname, 'scanHost.ts')],
            bundle: true,
            platform: 'node',
            format: 'cjs',
            external: ['vscode'],
            outfile: hostScript,
            logLevel: 'warning',
        });

        console.log(`Timing the start on ${workspace}: ${runs} runs, VS Code ${version}`);
        const results: HostResult[] = [];
        for (let i = 1; i <= runs; i++) {
            await checkAlone(cachePath, temp, force);
            const runFolder = path.join(temp, `run-${i}`);
            try {
                results.push(await runOnce(executable, hostScript, runFolder, workspace));
            } finally {
                removeFolder(runFolder);
            }
            console.log(`run ${i}: ${countsOf(results[results.length - 1])}`);
        }
        if (new Set(results.map(countsOf)).size > 1) {
            console.warn('\nThe runs found different files or Nodes: compare the lines above.');
        }
        printTable(results);
    } finally {
        removeFolder(temp);
    }
}

main().catch((error) => {
    console.error(messageOf(error));
    process.exit(1);
});
