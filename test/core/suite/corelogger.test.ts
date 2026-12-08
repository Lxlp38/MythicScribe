import * as assert from 'assert';

import { CoreLogger, getLogger, logRejection, setLogger } from '../../../src/core/log';

/** A logger that keeps what it is asked to log. */
function recordingLogger() {
    const calls: { method: keyof CoreLogger; args: unknown[] }[] = [];
    const record =
        (method: keyof CoreLogger) =>
        (...args: unknown[]) => {
            calls.push({ method, args });
        };
    const logger: CoreLogger = {
        trace: record('trace'),
        debug: record('debug'),
        info: record('info'),
        warn: record('warn'),
        error: record('error'),
    };
    return { logger, calls };
}

suite('The logger of the core', () => {
    // Runs first: no test before it has set a logger in this file's bundle.
    test('logs nothing, and throws nothing, until the extension sets a logger', () => {
        const logger = getLogger();
        assert.doesNotThrow(() => {
            logger.trace('a', 'b');
            logger.debug('a', 'b');
            logger.info('a');
            logger.warn('a', { silent: true });
            logger.error(new Error('a'), 'b');
        });
    });

    test('passes every call, with its arguments, to the logger the extension sets', () => {
        const { logger, calls } = recordingLogger();
        setLogger(logger);
        const error = new Error('broken');
        getLogger().trace('one', 'two');
        getLogger().debug('Loaded the Datasets in', '5ms');
        getLogger().info('No file selected.');
        getLogger().warn('No comment to restore', { silent: true });
        getLogger().error(error, "Couldn't read the Datasets", { silent: true });
        assert.deepStrictEqual(calls, [
            { method: 'trace', args: ['one', 'two'] },
            { method: 'debug', args: ['Loaded the Datasets in', '5ms'] },
            { method: 'info', args: ['No file selected.'] },
            { method: 'warn', args: ['No comment to restore', { silent: true }] },
            { method: 'error', args: [error, "Couldn't read the Datasets", { silent: true }] },
        ]);
    });

    test('logs the error that a promise no one awaits rejects with', async () => {
        const { logger, calls } = recordingLogger();
        setLogger(logger);
        const error = new Error('no colour picker');
        const promise = Promise.reject(error);
        logRejection(promise, 'Error while inserting a colour');
        await promise.catch(() => undefined);
        assert.deepStrictEqual(calls, [
            { method: 'error', args: [error, 'Error while inserting a colour'] },
        ]);
    });
});
