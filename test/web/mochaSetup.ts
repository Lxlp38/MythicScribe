// Mocha's browser build, which defines the global `mocha`: its sources need Node's modules.
import 'mocha/mocha.js';

// Before the test files are evaluated: they call `suite` and `test` as they load.
mocha.setup({ ui: 'tdd', reporter: undefined, timeout: 10000 });
