import type { CoreLogger } from '../../src/core/log';

const nothing = () => undefined;

/** A logger that writes nothing. */
export const quiet: CoreLogger = {
    trace: nothing,
    debug: nothing,
    info: nothing,
    warn: nothing,
    error: nothing,
};
