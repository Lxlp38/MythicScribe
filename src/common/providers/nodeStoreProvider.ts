import { onDidPutInUse } from '@core/datasets/datasetLoader';
import { setLambdaMechanics } from '@core/datasets/ScribeMechanic';
import { setNodesInFiles } from '@core/datasets/ScriptedEnums';
import { setNodesForCompletions } from '@core/mechanicLineCompletions';
import { getNodeFileType } from '@core/fileType';
import { NodeStore } from '@core/mythicnodes/nodeStore';

import { ConfigProvider } from './configProvider';
import { NodeDiagnosticCollection, reportFindingsTo } from './diagnosticProvider';

/**
 * The store of the extension: its Findings go to the Problems panel, at the levels that
 * `MythicScribe.checks` gives, and all of them again at once when that setting changes. The Enums
 * made of Nodes found in files, the registry of mechanics, for the Lambda Mechanics, and the
 * completions of a Mechanic line, for the metaskills, read it. Each new set of Datasets has it
 * read its documents again, from the text it keeps. On Windows and macOS, whose disks ignore case, VS Code takes two `file:` URIs whose
 * paths differ only in case for one document; the web build's `process` says `browser`.
 */
export const nodeStore = new NodeStore({
    findings: reportFindingsTo(NodeDiagnosticCollection),
    showMark: (kind) => !!ConfigProvider.registry.decorationOptions.get(kind),
    pathsIgnoreCase: process.platform === 'win32' || process.platform === 'darwin',
});

setNodesInFiles(nodeStore);
setLambdaMechanics(nodeStore);
setNodesForCompletions(nodeStore);
onDidPutInUse(() => nodeStore.readAllAgain(getNodeFileType));
ConfigProvider.registry.checks.registerCallback('configChange', () => nodeStore.publishAll());
