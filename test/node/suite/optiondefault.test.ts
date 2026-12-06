import * as assert from 'assert';

import * as vscode from 'vscode';

import { convertSchema } from '../../../src/common/datasets/schemaConversion';
import { SchemaDataset } from '../../../src/common/datasets/types/Schema';
import { getHoverForFileElement } from '../../../src/common/cursorLocationActions/providers/hoverprovider';
import { generateFileCompletion } from '../../../src/common/schemas/resolution/schemaResolution';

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

    /** The documentation of each option offered on a new line below a Node. */
    async function completionDocs(): Promise<Map<string, string | undefined>> {
        const document = await vscode.workspace.openTextDocument({
            language: 'yaml',
            content: 'a:\n  ',
        });
        const items = await generateFileCompletion(
            document,
            new vscode.Position(1, 2),
            { triggerKind: vscode.CompletionTriggerKind.Invoke, triggerCharacter: undefined },
            schema
        );
        return new Map(
            (items ?? []).map(({ label, documentation }) => [
                label as string,
                (documentation as vscode.MarkdownString | undefined)?.value,
            ])
        );
    }

    test('the completion of an option shows its default', async () => {
        assert.match((await completionDocs()).get('Interval') ?? '', /Default `20`/);
    });

    test('the completion of an option with no default shows none', async () => {
        const docs = await completionDocs();
        assert.ok(docs.has('Mode'));
        assert.strictEqual(docs.get('Mode'), undefined);
    });
});
