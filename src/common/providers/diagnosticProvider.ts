import * as vscode from 'vscode';
import type { ShownFinding, ShownLevel } from '@core/checks';
import { Check } from '@core/packageData';
import type { FindingsReport } from '@core/mythicnodes/nodeStore';
import { toVsRange, toVsUri } from '@common/utils/vscodeValues';

/** The Findings of the document store. */
export const NodeDiagnosticCollection = vscode.languages.createDiagnosticCollection('MythicScribe');

const SOURCE = 'MythicScribe';

/** The severity of each level of a Check. */
const severities: Record<ShownLevel, vscode.DiagnosticSeverity> = {
    information: vscode.DiagnosticSeverity.Information,
    warning: vscode.DiagnosticSeverity.Warning,
    error: vscode.DiagnosticSeverity.Error,
};

/** A Finding as an entry of the Problems panel: the level of its Check, and the Check as code. */
function toDiagnostic({ check, level, range, message }: ShownFinding): vscode.Diagnostic {
    const diagnostic = new vscode.Diagnostic(toVsRange(range), message, severities[level]);
    diagnostic.source = SOURCE;
    diagnostic.code = check;
    return diagnostic;
}

/** The Check of an entry of the Problems panel, if it shows a Finding. */
export function checkOf({ source, code }: vscode.Diagnostic): Check | undefined {
    return source === SOURCE ? Check.find((check) => check === code) : undefined;
}

/** Shows the Findings of a store as the entries of the collection. */
export function reportFindingsTo(diagnostics: vscode.DiagnosticCollection): FindingsReport {
    return {
        report: (uri, findings) => diagnostics.set(toVsUri(uri), findings.map(toDiagnostic)),
        forget: (uri) => diagnostics.delete(toVsUri(uri)),
        forgetAll: () => diagnostics.clear(),
    };
}
