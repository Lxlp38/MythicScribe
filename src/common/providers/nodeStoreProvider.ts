import { setNodesInFiles } from '@core/datasets/ScriptedEnums';
import { NodeStore } from '@core/mythicnodes/nodeStore';

import { ConfigProvider } from './configProvider';
import { NodeDiagnosticCollection, reportFindingsTo } from './diagnosticProvider';

/**
 * The store of the extension: its Findings go to the Problems panel when the setting says so,
 * and the Enums made of Nodes found in files read it. On Windows and macOS, whose disks ignore
 * case, VS Code takes two `file:` URIs whose paths differ only in case for one document; the web
 * build's `process` says `browser`.
 */
export const nodeStore = new NodeStore({
    findings: reportFindingsTo(NodeDiagnosticCollection),
    warn: () => !!ConfigProvider.registry.diagnosticsPolicy.get('enabled'),
    showMark: (kind) => !!ConfigProvider.registry.decorationOptions.get(kind),
    pathsIgnoreCase: process.platform === 'win32' || process.platform === 'darwin',
});

setNodesInFiles(nodeStore);
