import * as assert from 'assert';

import * as sinon from 'sinon';
import * as vscode from 'vscode';

import { getScribeEnumHandler } from '../../../src/common/datasets/ScribeEnum';

// Asking a colour Enum for its values opens the colour picker; it has no values to complete.
suite('Colour Enums', () => {
    setup(() => {
        // The picker writes into the active editor: there is none.
        sinon.stub(vscode.window, 'activeTextEditor').value(undefined);
        getScribeEnumHandler().initializeScriptedEnums();
    });

    teardown(() => sinon.restore());

    for (const name of ['color', 'rgbcolor']) {
        test(`the ${name} Enum gives an empty list of values`, () => {
            const dataset = getScribeEnumHandler().getEnum(name)!.getDataset();
            assert.ok(dataset instanceof Map, `${name} gave ${String(dataset)}`);
            assert.strictEqual(dataset.size, 0);
        });
    }
});
