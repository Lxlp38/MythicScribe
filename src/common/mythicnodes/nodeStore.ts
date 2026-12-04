/**
 * The document store: what was read of each document, its Nodes, findings and marks. It is the
 * only place that replaces or forgets a document. Drawing, CodeLenses, warnings, the graph and
 * the lists of names read from it.
 */
import * as vscode from 'vscode';
import { ScribeMechanicHandler, type MythicMechanic } from '@common/datasets/ScribeMechanic';
import { isLink, isNamed, kindsOf } from '@common/links';
import { registryKey } from '@common/objectInfos';
import { ConfigProvider } from '@common/providers/configProvider';
import { NodeDiagnosticCollection } from '@common/providers/diagnosticProvider';

import { MythicNode, NodeLink, NodeLookup } from './MythicNode';
import { Finding, NodeFileType, NodeMark, readNodes } from './readNodes';

/** What the store keeps of a document. */
interface StoredDocument {
    uri: vscode.Uri;
    nodes: MythicNode[];
    findings: Finding[];
    marks: NodeMark[];
    /** The Links that name nothing, as findings. */
    brokenLinks: Finding[];
}

/** A kind of Node and a name, as one key. */
function nameKey(type: registryKey, name: string): string {
    return `${type}:${name}`;
}

export class NodeStore implements NodeLookup {
    private documents = new Map<string, StoredDocument>();
    /** The Nodes of each name: two files can define the same one. */
    private named = new Map<string, MythicNode[]>();

    constructor(
        private readonly options: {
            /** Where the warnings go. */
            diagnostics?: vscode.DiagnosticCollection;
            /** Whether to show the warnings now. */
            warn?: () => boolean;
            /** Whether the settings turn a kind of mark on. All are on by default. */
            showMark?: (kind: NodeMark['kind']) => boolean;
        } = {}
    ) {}

    /** Reads the text of a document and keeps it in place of what was read before. */
    replaceDocument(uri: vscode.Uri, fileType: NodeFileType, text: string): void {
        const before = this.namesIn(uri);
        this.remove(uri);
        const document = this.add(uri, fileType, text);
        this.checkLinks(document);
        this.publish(document.uri);
        this.recheckLinksTo(this.changedNames(before, this.namesIn(uri)), uri);
    }

    /** Forgets everything and reads each document, checking the Links once all are read. */
    replaceAll(documents: { uri: vscode.Uri; fileType: NodeFileType; text: string }[]): void {
        this.forgetAll();
        const added = documents.map(({ uri, fileType, text }) => this.add(uri, fileType, text));
        for (const document of added) {
            this.checkLinks(document);
            this.publish(document.uri);
        }
    }

    /** Forgets a document: its Nodes, marks, CodeLenses and warnings together. */
    forgetDocument(uri: vscode.Uri): void {
        const before = this.namesIn(uri);
        this.remove(uri);
        this.options.diagnostics?.delete(uri);
        this.recheckLinksTo(before, uri);
    }

    forgetAll(): void {
        for (const { uri } of [...this.documents.values()]) {
            this.remove(uri);
        }
        this.options.diagnostics?.clear();
    }

    /** The first Node of the kind with the name. */
    getNode(type: registryKey, name: string): MythicNode | undefined {
        return this.named.get(nameKey(type, name))?.[0];
    }

    /** Each Node of the kind with the name, one per file that defines it. */
    getNodes(type: registryKey, name: string): MythicNode[] {
        return this.named.get(nameKey(type, name)) ?? [];
    }

    hasNode(type: registryKey, name: string): boolean {
        return this.named.has(nameKey(type, name));
    }

    /** Each Node of the kind, in every document. */
    nodesOf(type: registryKey): MythicNode[] {
        return [...this.documents.values()].flatMap(({ nodes }) =>
            nodes.filter((node) => node.type === type)
        );
    }

    /** The Nodes of the kind by name: the first of each name. */
    namedNodesOf(type: registryKey): Map<string, MythicNode> {
        const named = new Map<string, MythicNode>();
        for (const node of this.nodesOf(type)) {
            if (!named.has(node.name.text)) {
                named.set(node.name.text, node);
            }
        }
        return named;
    }

    /**
     * The Links of a Node. A Built-in name of a reagent or an enchantment is one only while a
     * file defines the Node.
     */
    linksOf(node: MythicNode): NodeLink[] {
        return node.links.filter(({ link }) =>
            isLink(link, (type, name) => this.hasNode(type, name))
        );
    }

    /** The warnings of a document: its findings and its Links that name nothing. */
    warningsOf(uri: vscode.Uri): vscode.Diagnostic[] {
        const document = this.documents.get(uri.toString());
        if (!document) {
            return [];
        }
        return [...document.findings, ...document.brokenLinks].map(({ range, message }) => {
            const diagnostic = new vscode.Diagnostic(
                range,
                message,
                vscode.DiagnosticSeverity.Warning
            );
            diagnostic.source = 'MythicScribe';
            return diagnostic;
        });
    }

    /** The marks of a document. */
    marksOf(uri: vscode.Uri): readonly NodeMark[] {
        return this.documents.get(uri.toString())?.marks ?? [];
    }

    /** The marks of a document that the settings turn on. */
    shownMarksOf(uri: vscode.Uri): NodeMark[] {
        const { showMark } = this.options;
        return this.marksOf(uri).filter(({ kind }) => !showMark || showMark(kind));
    }

    /**
     * Drops the marks of a document that an edit made wrong, until it is read again. Says
     * whether it dropped any.
     */
    dropMarks(uri: vscode.Uri, isWrong: (mark: NodeMark) => boolean): boolean {
        const document = this.documents.get(uri.toString());
        if (!document) {
            return false;
        }
        const count = document.marks.length;
        document.marks = document.marks.filter((mark) => !isWrong(mark));
        return document.marks.length < count;
    }

    /** Sends the warnings of a document where they are shown, or takes them away. */
    private publish(uri: vscode.Uri): void {
        const { diagnostics, warn } = this.options;
        if (!diagnostics) {
            return;
        }
        if (warn && !warn()) {
            diagnostics.delete(uri);
            return;
        }
        diagnostics.set(uri, this.warningsOf(uri));
    }

    private add(uri: vscode.Uri, fileType: NodeFileType, text: string): StoredDocument {
        const reading = readNodes(text, fileType, uri);
        const document: StoredDocument = { uri, ...reading, brokenLinks: [] };
        this.documents.set(uri.toString(), document);
        for (const node of document.nodes) {
            const key = nameKey(node.type, node.name.text);
            this.named.set(key, [...(this.named.get(key) ?? []), node]);
            const mechanic = node.metadata.get('lambdaMechanic') as MythicMechanic | undefined;
            if (mechanic) {
                ScribeMechanicHandler.registry.mechanic.addLambdaMechanic(uri.toString(), mechanic);
            }
        }
        return document;
    }

    private remove(uri: vscode.Uri): void {
        const document = this.documents.get(uri.toString());
        if (!document) {
            return;
        }
        this.documents.delete(uri.toString());
        for (const node of document.nodes) {
            const key = nameKey(node.type, node.name.text);
            const left = (this.named.get(key) ?? []).filter((named) => named !== node);
            if (left.length > 0) {
                this.named.set(key, left);
            } else {
                this.named.delete(key);
            }
        }
        ScribeMechanicHandler.registry.mechanic.clearLambdaContainer(uri.toString());
    }

    /** The names that a document defines. */
    private namesIn(uri: vscode.Uri): Set<string> {
        const nodes = this.documents.get(uri.toString())?.nodes ?? [];
        return new Set(nodes.map((node) => nameKey(node.type, node.name.text)));
    }

    /** The names in one set and not the other. */
    private changedNames(before: Set<string>, after: Set<string>): Set<string> {
        const changed = new Set<string>();
        before.forEach((name) => !after.has(name) && changed.add(name));
        after.forEach((name) => !before.has(name) && changed.add(name));
        return changed;
    }

    /** Warns of each Link to a Node that no file defines, unless it is a Built-in name. */
    private checkLinks(document: StoredDocument): void {
        document.brokenLinks = document.nodes.flatMap((node) =>
            this.linksOf(node)
                .filter(({ link }) => !isNamed(link, (type, name) => this.hasNode(type, name)))
                .map(({ link, range }) => ({
                    range,
                    message: `Unresolved ${link.registry} at ${node.name.text} -> ${link.name}`,
                }))
        );
    }

    /** Checks again the other documents whose Links name one of the names. */
    private recheckLinksTo(names: Set<string>, except: vscode.Uri): void {
        if (names.size === 0) {
            return;
        }
        for (const document of this.documents.values()) {
            if (document.uri.toString() === except.toString()) {
                continue;
            }
            const linksToName = document.nodes.some((node) =>
                node.links.some(({ link }) =>
                    kindsOf(link).some((type) => names.has(nameKey(type, link.name)))
                )
            );
            if (linksToName) {
                this.checkLinks(document);
                this.publish(document.uri);
            }
        }
    }
}

/** The store of the extension: its warnings go to the Problems panel when the setting says so. */
export const nodeStore = new NodeStore({
    diagnostics: NodeDiagnosticCollection,
    warn: () => !!ConfigProvider.registry.diagnosticsPolicy.get('enabled'),
    showMark: (kind) => !!ConfigProvider.registry.decorationOptions.get(kind),
});
