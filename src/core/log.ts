/**
 * The logger the core writes to. The core does not depend on VS Code
 * (docs/adr/0001-the-core-does-not-depend-on-vs-code.md): the extension sets the logger at
 * activation, and until it does the core logs nothing.
 */

export type LogOptions = {
    /** Only logs: shows the user no message. */
    silent?: boolean;
};

/** What the core asks of a logger. */
export interface CoreLogger {
    trace(...message: string[]): void;
    debug(...message: string[]): void;
    info(message: string, options?: LogOptions): void;
    warn(message: string, options?: LogOptions): void;
    error(error: unknown, message?: string, options?: LogOptions): void;
}

function logNothing(): void {
    // The extension has set no logger yet.
}

const silentLogger: CoreLogger = {
    trace: logNothing,
    debug: logNothing,
    info: logNothing,
    warn: logNothing,
    error: logNothing,
};

let logger: CoreLogger = silentLogger;

/** Makes the core log to `newLogger`: the extension calls it at activation. */
export function setLogger(newLogger: CoreLogger): void {
    logger = newLogger;
}

/** The logger the core writes to: the one the extension set, or one that logs nothing. */
export function getLogger(): CoreLogger {
    return logger;
}

/** Logs the error that a promise no one awaits rejects with. */
export function logRejection(promise: Promise<unknown>, message: string): void {
    promise.catch((error: unknown) => {
        getLogger().error(error, message);
    });
}
