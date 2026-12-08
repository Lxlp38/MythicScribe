import { setNodesInFiles } from '@common/datasets/ScriptedEnums';
import { NodeStore } from '@common/mythicnodes/nodeStore';

import { ConfigProvider } from './configProvider';
import { NodeDiagnosticCollection, reportFindingsTo } from './diagnosticProvider';

/**
 * The store of the extension: its Findings go to the Problems panel when the setting says so,
 * and the Enums made of Nodes found in files read it.
 */
export const nodeStore = new NodeStore({
    findings: reportFindingsTo(NodeDiagnosticCollection),
    warn: () => !!ConfigProvider.registry.diagnosticsPolicy.get('enabled'),
    showMark: (kind) => !!ConfigProvider.registry.decorationOptions.get(kind),
});

setNodesInFiles(nodeStore);
