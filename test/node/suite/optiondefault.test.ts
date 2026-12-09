import * as assert from 'assert';

import * as vscode from 'vscode';

import { convertSchema } from '../../../src/core/datasets/schemaConversion';
import { SchemaDataset } from '../../../src/core/datasets/types/Schema';
import { getHoverForFileElement } from '../../../src/common/cursorLocationActions/providers/hoverprovider';

// A Schema option's default is Markdown, as the wiki writes it.
suite("A Schema option's default", () => {
    const data: SchemaDataset = {
        Interval: { type: 'integer', description: 'How often it runs', default: '`20`' },
        Mode: { type: 'string', description: 'How it runs' },
    };
    const schema = convertSchema('test', data, {
        getSchema: () => ({}),
        getEnum: () => undefined,
        getMobVariables: () => ({}),
    });

    function hover(key: string): string {
        return getHoverForFileElement(key, schema[key])
            .contents.map((content) => (content as vscode.MarkdownString).value)
            .join('\n');
    }

    test('the hover of an option shows its default', () => {
        assert.match(hover('Interval'), /Default `20`/);
    });

    test('the hover of an option with no default shows none', () => {
        assert.doesNotMatch(hover('Mode'), /Default/);
    });
});
