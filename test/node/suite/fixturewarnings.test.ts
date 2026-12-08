import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { globSync } from 'glob';
import * as vscode from 'vscode';
import { URI } from 'vscode-uri';

import { loadDatasetsAndScan } from '../../../src/common/datasets/datasets';
import { mobVariables } from '../../../src/common/datasets/schemaDatasets';
import { getNodeFileType } from '../../../src/common/fileType';
import { NodeStore } from '../../../src/common/mythicnodes/nodeStore';
import { getMobVariables } from '../../../src/common/schemas/actions/getMobVariables';
import { nodeStore } from '../../../src/common/providers/nodeStoreProvider';
import { extensionSettings } from '../../../src/common/providers/configProvider';
import { setSettings } from '../../../src/common/settings';

// The checkout, not the copy of the fixtures in dist/: the test writes the saved list there.
const checkout = path.resolve(__dirname, '../../../..');
const root = path.join(checkout, 'test/fixtures/mythicmobs');
const saved = path.join(checkout, 'test/fixtures/mythicmobs-warnings.txt');

suite(
    'The warnings of the fixture folder. To change the saved list on purpose, run ' +
        '`UPDATE_FIXTURE_WARNINGS=1 pnpm test`: it writes test/fixtures/mythicmobs-warnings.txt',
    () => {
        let storage: string;

        // The data the extension ships with, loaded as activate() loads it.
        suiteSetup(async function () {
            this.timeout(60000);
            storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
            const context = {
                extensionUri: vscode.extensions.getExtension('Lxlp.mythicscribe')!.extensionUri,
                globalStorageUri: vscode.Uri.file(storage),
            } as vscode.ExtensionContext;
            setSettings(extensionSettings);
            mobVariables.value = (context) => getMobVariables(context, nodeStore);
            await loadDatasetsAndScan(context);
        });
        suiteTeardown(() => fs.rmSync(storage, { recursive: true }));

        /** Each warning of a scan of the folder, as `<file>:<line>: <message>`. */
        function scan(): string[] {
            // As scanAllDocuments: the files of the default `parsingGlobPattern` that have a
            // file type whose Nodes are read, read together into one store.
            const documents = globSync('**/*.{yaml,yml}', { cwd: root, posix: true })
                .sort()
                .flatMap((file) => {
                    const fsPath = path.join(root, file);
                    const uri = URI.file(fsPath).toString();
                    const fileType = getNodeFileType(uri);
                    const text = fs.readFileSync(fsPath, 'utf8');
                    return fileType ? [{ file, uri, fileType, text }] : [];
                });
            const store = new NodeStore();
            store.replaceAll(documents);
            return documents.flatMap(({ file, uri }) =>
                store
                    .warningsOf(uri)
                    .map(({ range, message }) => ({ line: range.start.line + 1, message }))
                    .sort((a, b) => a.line - b.line || a.message.localeCompare(b.message))
                    .map(({ line, message }) => `${file}:${line}: ${message}`)
            );
        }

        test('are the saved ones', () => {
            const found = scan().join('\n') + '\n';
            if (process.env.UPDATE_FIXTURE_WARNINGS) {
                fs.writeFileSync(saved, found);
            }
            assert.strictEqual(found, fs.readFileSync(saved, 'utf8').replace(/\r\n/g, '\n'));
        });
    }
);
