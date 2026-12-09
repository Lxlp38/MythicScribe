import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { globSync } from 'glob';
import { URI } from 'vscode-uri';

import { readAndUseDatasets } from '../../../src/core/datasets/datasetLoader';
import { mobVariables } from '../../../src/core/datasets/schemaDatasets';
import { getNodeFileType } from '../../../src/core/fileType';
import { NodeStore } from '../../../src/core/mythicnodes/nodeStore';
import { getMobVariables } from '../../../src/core/schemas/actions/getMobVariables';
import { setSettings } from '../../../src/core/settings';
import { defaultSettings } from '../defaultSettings';
import { nodeDatasetHost } from '../nodeDatasetHost';
import { checkoutRoot } from '../shippedDatasets';

const checkout = checkoutRoot();
const root = path.join(checkout, 'test/fixtures/mythicmobs');
const saved = path.join(checkout, 'test/fixtures/mythicmobs-warnings.txt');

suite(
    'The warnings of the fixture folder. To change the saved list on purpose, run ' +
        '`UPDATE_FIXTURE_WARNINGS=1 pnpm run test:core`: it writes test/fixtures/mythicmobs-warnings.txt',
    () => {
        let storage: string;

        // The data the extension ships with, loaded as activate() loads it.
        suiteSetup(async function () {
            this.timeout(60000);
            storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mythicscribe-'));
            setSettings(defaultSettings({ checkLevel: () => 'warning' }));
            const nodes = new NodeStore();
            mobVariables.value = (context) => getMobVariables(context, nodes);
            await readAndUseDatasets(nodeDatasetHost(storage));
        });
        suiteTeardown(() => {
            setSettings(defaultSettings());
            fs.rmSync(storage, { recursive: true });
        });

        /**
         * Each warning of a scan of the folder, with every Check at `"warning"`, as
         * `<file>:<line>: <check>: <message>`.
         */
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
                    .findingsOf(uri)
                    .map(({ check, range, message }) => ({
                        line: range.start.line + 1,
                        message: `${check}: ${message}`,
                    }))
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
