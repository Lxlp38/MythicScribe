// Runs in the extension host of the VS Code that scan.ts starts. Activates the extension, waits
// for its scan of the workspace to end, and writes what it timed, with the lines of its debug log,
// to the file BENCH_OUT names.
import * as fs from 'fs';
import * as path from 'path';

import * as vscode from 'vscode';

import type { MythicScribeApi } from '../../src/MythicScribe';

/** What one run writes, for scan.ts to read. Times are in ms from the start of the activation. */
export interface HostResult {
    activateMs: number;
    /** When the log said that the scan had ended. */
    scanDoneMs: number;
    /** The lines of the extension's debug log. */
    log: string[];
}

/** How long the scan may take before the run fails. */
const SCAN_TIMEOUT_MS = 120_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The lines of the extension's log files in a profile's log folder. */
function logLines(folder: string): string[] {
    if (!fs.existsSync(folder)) {
        return [];
    }
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) {
            return logLines(full);
        }
        return /MythicScribe/i.test(entry.name) ? fs.readFileSync(full, 'utf8').split(/\r?\n/) : [];
    });
}

/**
 * Stops the run at once when the folder's own settings, which win over the profile's, keep the
 * scan from running or from logging its end, rather than waiting for a line that cannot come.
 */
function checkSettings(): void {
    const settings = vscode.workspace.getConfiguration('MythicScribe');
    const logLevel = settings.get<string>('logLevel');
    if (logLevel !== 'debug' && logLevel !== 'trace') {
        throw new Error(
            `MythicScribe.logLevel is ${logLevel} in the folder's settings: the bench needs debug`
        );
    }
    const policy = settings.get<{ parseOnStartup?: boolean }>('fileParsingPolicy');
    if (policy?.parseOnStartup === false) {
        throw new Error(
            "MythicScribe.fileParsingPolicy.parseOnStartup is false in the folder's settings: the bench needs the scan"
        );
    }
}

export async function run(): Promise<void> {
    const { BENCH_OUT: out, BENCH_LOGS: logs } = process.env;
    if (!out || !logs) {
        throw new Error('BENCH_OUT and BENCH_LOGS must be set');
    }
    const extension = vscode.extensions.getExtension<MythicScribeApi>('Lxlp.mythicscribe');
    if (!extension) {
        throw new Error('The extension is not loaded');
    }
    checkSettings();

    const start = performance.now();
    const api = await extension.activate();
    const activateMs = performance.now() - start;
    // The log is polled only from the end of the Dataset load, which the scan follows: its reads
    // of the log block this thread, which the extension shares, and would slow the load down.
    await api.whenDatasetsLoaded();

    // The last line of the scan in the log says it has ended.
    let log = logLines(logs);
    while (!log.some((line) => line.includes('Finished scanning all documents'))) {
        if (performance.now() - start > SCAN_TIMEOUT_MS) {
            throw new Error(`The scan did not end within ${SCAN_TIMEOUT_MS / 1000} s`);
        }
        await sleep(50);
        log = logLines(logs);
    }
    const scanDoneMs = performance.now() - start;

    const result: HostResult = { activateMs, scanDoneMs, log };
    fs.writeFileSync(out, JSON.stringify(result));
}
