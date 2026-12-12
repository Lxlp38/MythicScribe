import { setLambdaMechanics } from '@core/datasets/ScribeMechanic';
import { setNodesInFiles } from '@core/datasets/composedEnums';
import { setNodesForCompletions } from '@core/mechanicLineCompletions';
import { HeldFindings } from '@core/mythicnodes/heldFindings';
import { NodeStore } from '@core/mythicnodes/nodeStore';

import { ConfigProvider } from './configProvider';
import { NodeDiagnosticCollection, reportFindingsTo } from './diagnosticProvider';

/** The way of the store's Findings to the Problems panel: they wait for a pause in the edits. */
export const heldFindings = new HeldFindings(reportFindingsTo(NodeDiagnosticCollection));

/**
 * The store of the extension: its Findings go to the Problems panel, at the levels that
 * `MythicScribe.checks` gives, and all of them again at once when that setting changes. The Enums
 * made of Nodes found in files, the registry of mechanics, for the Lambda Mechanics, and the
 * completions of a Mechanic line, for the metaskills, read it. Each new set of Datasets has it
 * read its documents again, in `src/common/mythicnodes/utils/NodeEvents.ts`. On Windows and
 * macOS, whose disks ignore case, VS Code takes two `file:` URIs whose paths differ only in case
 * for one document; the web build's `process` says `browser`.
 */
export const nodeStore = new NodeStore({
    findings: heldFindings,
    showMark: (kind) => !!ConfigProvider.registry.decorationOptions.get(kind),
    pathsIgnoreCase: process.platform === 'win32' || process.platform === 'darwin',
});

setNodesInFiles(nodeStore);
setLambdaMechanics(nodeStore);
setNodesForCompletions(nodeStore);
ConfigProvider.registry.checks.registerCallback('configChange', () => {
    nodeStore.publishAll();
    heldFindings.release();
});
