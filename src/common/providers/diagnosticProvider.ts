import * as vscode from 'vscode';
import type { FindingsReport } from '@common/mythicnodes/nodeStore';
import type { Finding } from '@common/mythicnodes/readNodes';
import { toVsRange, toVsUri } from '@common/utils/vscodeValues';

/** The warnings of the document store. */
export const NodeDiagnosticCollection = vscode.languages.createDiagnosticCollection('MythicScribe');

/** A Finding as a warning of the Problems panel. */
function toDiagnostic({ range, message }: Finding): vscode.Diagnostic {
    const diagnostic = new vscode.Diagnostic(
        toVsRange(range),
        message,
        vscode.DiagnosticSeverity.Warning
    );
    diagnostic.source = 'MythicScribe';
    return diagnostic;
}

/** Shows the Findings of a store as the warnings of the collection. */
export function reportFindingsTo(diagnostics: vscode.DiagnosticCollection): FindingsReport {
    return {
        report: (uri, findings) => diagnostics.set(toVsUri(uri), findings.map(toDiagnostic)),
        forget: (uri) => diagnostics.delete(toVsUri(uri)),
        forgetAll: () => diagnostics.clear(),
    };
}
