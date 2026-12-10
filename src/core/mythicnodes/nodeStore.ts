/**
 * The document store: the text of each document and what was read of it, its Nodes, Findings
 * and marks. It is the only place that replaces or forgets a document. Drawing, CodeLenses,
 * warnings, the graph, the lists of names and the registry of mechanics, for the Lambda
 * Mechanics, read from it. The extension keeps the one it uses, shows its Findings in the
 * Problems panel in `src/common/providers/nodeStoreProvider.ts`, and has it read its documents
 * again when a new set of Datasets is put in use, in `src/common/mythicnodes/utils/NodeEvents.ts`.
 */
import type { Range } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { type Finding, ShownFinding, shownFindings, type SilencedRows } from '@core/checks';
import { optionsAskedOf } from '@core/datasets/composedEnums';
import type { LambdaMechanicLookup } from '@core/datasets/ScribeMechanic';
import type { Mechanic } from '@core/datasets/types/Mechanic';
import { isLink, isNamed, kindsInWords } from '@core/links';
import type { NodeKind } from '@core/fileType';

import { MythicNode, NodeLink, NodeLookup } from './MythicNode';
import { lambdaMechanicOf, NodeFileType, NodeMark, readNodes } from './readNodes';

/** A document of Nodes, as the store reads it. */
export interface NodeFile {
    uri: string;
    fileType: NodeFileType;
    text: string;
}

/** A change of a document's text: the range it replaced, and the text put there. */
export interface TextChange {
    range: Range;
    text: string;
}

/** What the store keeps of a document. */
interface StoredDocument {
    uri: string;
    /** The text it was read from, which a new set of Datasets reads again. */
    text: string;
    nodes: MythicNode[];
    findings: Finding[];
    marks: NodeMark[];
    /** The rows that line comments cover, and the Checks they silence there. */
    silenced: SilencedRows;
    /** The Links that name nothing, as findings. */
    brokenLinks: Finding[];
}

/**
 * Where the store sends the Findings of each document, such as the Problems panel: those of the
 * Checks that are on, each with its level.
 */
export interface FindingsReport {
    /** Shows the Findings of a document, in place of those it showed before. */
    report(uri: string, findings: ShownFinding[]): void;
    /** Takes away the Findings of a document. */
    forget(uri: string): void;
    /** Takes away the Findings of every document. */
    forgetAll(): void;
}

/** A kind of Node and a name, as one key. */
function nameKey(type: NodeKind, name: string): string {
    return `${type}:${name}`;
}

/** Adds a value to the list of a key. */
function addTo<T>(map: Map<string, T[]>, key: string, value: T): void {
    map.set(key, [...(map.get(key) ?? []), value]);
}

/** Takes a value out of the list of a key, and the key with its last value. */
function takeFrom<T>(map: Map<string, T[]>, key: string, value: T): void {
    const left = (map.get(key) ?? []).filter((other) => other !== value);
    if (left.length > 0) {
        map.set(key, left);
    } else {
        map.delete(key);
    }
}

export class NodeStore implements NodeLookup, LambdaMechanicLookup {
    /** The documents, by {@link keyOf} their URI. */
    private documents = new Map<string, StoredDocument>();
    /** The Nodes of each name: two files can define the same one. */
    private named = new Map<string, MythicNode[]>();
    /** The definitions of the Lambda Mechanics of each name, in lower case, one per Node. */
    private lambdas = new Map<string, Mechanic[]>();

    constructor(
        private readonly options: {
            /** Where the Findings go. */
            findings?: FindingsReport;
            /** Whether the settings turn a kind of mark on. All are on by default. */
            showMark?: (kind: NodeMark['kind']) => boolean;
            /**
             * Whether two `file:` URIs whose paths differ only in case name one document, as on
             * the disks of Windows and macOS.
             */
            pathsIgnoreCase?: boolean;
        } = {}
    ) {}

    /**
     * The key of a URI: equal for the URIs of one document. Every lookup of a document goes
     * through it. The store keeps the URI it was given, under which the Findings go.
     */
    keyOf(uri: string): string {
        if (!this.options.pathsIgnoreCase || !uri.startsWith('file:')) {
            return uri;
        }
        const parsed = URI.parse(uri);
        return parsed.with({ path: parsed.path.toLowerCase() }).toString();
    }

    /** The URIs of the documents at a URI or under it, as a folder. */
    urisUnder(folderUri: string): string[] {
        const folder = this.keyOf(folderUri).replace(/\/$/, '');
        return [...this.documents]
            .filter(([key]) => key === folder || key.startsWith(`${folder}/`))
            .map(([, { uri }]) => uri);
    }

    /**
     * Reads the text of a document and keeps it in place of what was read before. The other
     * documents are checked again where they link to a name that it changed (`namesChangedBy`).
     */
    replaceDocument(uri: string, fileType: NodeFileType, text: string): void {
        const changed = this.namesChangedBy(uri, () => {
            const stored = this.remove(uri);
            if (stored && stored.uri !== uri) {
                this.options.findings?.forget(stored.uri);
            }
            const document = this.add(uri, fileType, text);
            this.checkLinks(document);
            this.publish(document.uri);
        });
        this.recheckLinksTo(changed, uri);
    }

    /** Forgets everything and reads each document, checking the Links once all are read. */
    replaceAll(documents: NodeFile[]): void {
        this.forgetAll();
        const added = documents.map(({ uri, fileType, text }) => this.add(uri, fileType, text));
        for (const document of added) {
            this.checkLinks(document);
            this.publish(document.uri);
        }
    }

    /**
     * Reads every document again, with the file type that its URI has now, and checks the Links
     * once all are read: what a new set of Datasets asks. A document open in the editor is read
     * from the text that `openText` gives, else from the text the store keeps: no disk is read. A
     * document whose URI has no file type of Nodes now is forgotten.
     */
    readAllAgain(
        fileTypeOf: (uri: string) => NodeFileType | undefined,
        openText: (uri: string) => string | undefined = () => undefined
    ): void {
        const documents = [...this.documents.values()].flatMap(({ uri, text }) => {
            const fileType = fileTypeOf(uri);
            return fileType ? [{ uri, fileType, text: openText(uri) ?? text }] : [];
        });
        this.replaceAll(documents);
    }

    /**
     * Forgets a document: its Nodes, marks, CodeLenses and warnings together. The other documents
     * are checked again where they link to a name that it changed (`namesChangedBy`).
     */
    forgetDocument(uri: string): void {
        const changed = this.namesChangedBy(uri, () => {
            const stored = this.remove(uri);
            this.options.findings?.forget(stored?.uri ?? uri);
        });
        this.recheckLinksTo(changed, uri);
    }

    forgetAll(): void {
        for (const { uri } of this.documents.values()) {
            this.remove(uri);
        }
        this.options.findings?.forgetAll();
    }

    /** The definition of the Lambda Mechanic of a name, such as `skill:Foo`, in any case. */
    lambdaMechanic(name: string): Mechanic | undefined {
        return this.lambdas.get(name.toLowerCase())?.[0];
    }

    /** The definition of the Lambda Mechanic of each metaskill that defines one. */
    lambdaMechanics(): Mechanic[] {
        return [...this.lambdas.values()].flat();
    }

    /** The first Node of the kind with the name. */
    getNode(type: NodeKind, name: string): MythicNode | undefined {
        return this.named.get(nameKey(type, name))?.[0];
    }

    /** Each Node of the kind with the name, one per file that defines it. */
    getNodes(type: NodeKind, name: string): MythicNode[] {
        return this.named.get(nameKey(type, name)) ?? [];
    }

    hasNode(type: NodeKind, name: string): boolean {
        return this.named.has(nameKey(type, name));
    }

    /** Each Node of the kind, in every document. */
    nodesOf(type: NodeKind): MythicNode[] {
        return [...this.documents.values()].flatMap(({ nodes }) =>
            nodes.filter((node) => node.type === type)
        );
    }

    /** The Nodes of the documents at the URIs, of every kind. */
    nodesIn(uris: readonly string[]): MythicNode[] {
        const keys = new Set(uris.map((uri) => this.keyOf(uri)));
        return [...this.documents]
            .filter(([key]) => keys.has(key))
            .flatMap(([, { nodes }]) => nodes);
    }

    /** How many Nodes the documents define, of every kind. */
    nodeCount(): number {
        let count = 0;
        for (const { nodes } of this.documents.values()) {
            count += nodes.length;
        }
        return count;
    }

    /** The Nodes of the kind by name: the first of each name. */
    namedNodesOf(type: NodeKind): Map<string, MythicNode> {
        const named = new Map<string, MythicNode>();
        for (const node of this.nodesOf(type)) {
            if (!named.has(node.name.text)) {
                named.set(node.name.text, node);
            }
        }
        return named;
    }

    /**
     * The Links of a Node. A Built-in name is one only while a file defines the Node.
     */
    linksOf(node: MythicNode): NodeLink[] {
        return node.links.filter(({ link }) =>
            isLink(link, (type, name) => this.hasNode(type, name))
        );
    }

    /**
     * The Findings of a document, of the Checks that are on now: those of its reading and its
     * Links that name nothing, but those that its line comments silence.
     */
    findingsOf(uri: string): ShownFinding[] {
        const document = this.documents.get(this.keyOf(uri));
        if (!document) {
            return [];
        }
        return shownFindings([...document.findings, ...document.brokenLinks], document.silenced);
    }

    /** Sends the Findings of every document again: what a change of the levels of the Checks asks. */
    publishAll(): void {
        for (const { uri } of this.documents.values()) {
            this.publish(uri);
        }
    }

    /** The marks of a document. */
    marksOf(uri: string): readonly NodeMark[] {
        return this.documents.get(this.keyOf(uri))?.marks ?? [];
    }

    /** The marks of a document that the settings turn on. */
    shownMarksOf(uri: string): NodeMark[] {
        const { showMark } = this.options;
        return this.marksOf(uri).filter(({ kind }) => !showMark || showMark(kind));
    }

    /**
     * Drops the marks of a document that an edit made wrong, until it is read again, and says
     * whether it dropped any. A change that adds or takes away a line break moves the rows below
     * it: every mark from its row down goes. One within a row drops the delay of that row.
     */
    edited(uri: string, changes: readonly TextChange[]): boolean {
        const document = this.documents.get(this.keyOf(uri));
        if (!document) {
            return false;
        }
        let firstMovedRow: number | undefined;
        const typedRows = new Set<number>();
        for (const { range, text } of changes) {
            const row = range.start.line;
            if (text.includes('\n') || range.end.line > row) {
                firstMovedRow = Math.min(firstMovedRow ?? row, row);
            } else {
                typedRows.add(row);
            }
        }
        const count = document.marks.length;
        document.marks = document.marks.filter(
            ({ kind, range }) =>
                !(firstMovedRow !== undefined && range.end.line >= firstMovedRow) &&
                !(kind === 'delayTracking' && typedRows.has(range.start.line))
        );
        return document.marks.length < count;
    }

    /** Sends the Findings of a document where they are shown. */
    private publish(uri: string): void {
        this.options.findings?.report(uri, this.findingsOf(uri));
    }

    private add(uri: string, fileType: NodeFileType, text: string): StoredDocument {
        const reading = readNodes(text, fileType, uri);
        const document: StoredDocument = { uri, text, ...reading, brokenLinks: [] };
        this.documents.set(this.keyOf(uri), document);
        for (const node of document.nodes) {
            addTo(this.named, nameKey(node.type, node.name.text), node);
            const mechanic = lambdaMechanicOf(node);
            mechanic?.name.forEach((name) => addTo(this.lambdas, name.toLowerCase(), mechanic));
        }
        return document;
    }

    /** Takes a document out of the store, and gives what it kept of it. */
    private remove(uri: string): StoredDocument | undefined {
        const key = this.keyOf(uri);
        const document = this.documents.get(key);
        if (!document) {
            return undefined;
        }
        this.documents.delete(key);
        for (const node of document.nodes) {
            takeFrom(this.named, nameKey(node.type, node.name.text), node);
            const mechanic = lambdaMechanicOf(node);
            mechanic?.name.forEach((name) => takeFrom(this.lambdas, name.toLowerCase(), mechanic));
        }
        return document;
    }

    /** The names that a document defines. */
    private namesIn(uri: string): Set<string> {
        const nodes = this.documents.get(this.keyOf(uri))?.nodes ?? [];
        return new Set(nodes.map((node) => nameKey(node.type, node.name.text)));
    }

    /** The names in one set and not the other. */
    private changedNames(before: Set<string>, after: Set<string>): Set<string> {
        const changed = new Set<string>();
        before.forEach((name) => !after.has(name) && changed.add(name));
        after.forEach((name) => !before.has(name) && changed.add(name));
        return changed;
    }

    /**
     * Makes a change of a document, and gives the names that came or went with it, and those
     * whose value of an option that a Composed Enum asks (`where`) changed, whether the
     * document defines the Node or one of its templates: whether the Enum holds them can change.
     */
    private namesChangedBy(uri: string, change: () => void): Set<string> {
        const names = this.namesIn(uri);
        const values = this.askedValues(uri);
        change();
        const changed = this.changedNames(names, this.namesIn(uri));
        this.changedValues(values, this.askedValues(uri)).forEach((name) => changed.add(name));
        return changed;
    }

    /**
     * The values of the options that the Composed Enums in use ask of each name (`where`), as
     * `templatedOption` gives them, of the Nodes whose values a new reading of the document can
     * change: its own, and every Node that builds on a template, which it may define.
     */
    private askedValues(uri: string): Map<string, string> {
        const documentKey = this.keyOf(uri);
        const askedOf = new Map<NodeKind, string[]>();
        const values = new Map<string, string>();
        for (const [key, { nodes }] of this.documents) {
            for (const node of nodes) {
                if (key !== documentKey && node.templates.size === 0) {
                    continue;
                }
                const asked = askedOf.get(node.type) ?? optionsAskedOf(node.type);
                askedOf.set(node.type, asked);
                if (asked.length > 0) {
                    const name = nameKey(node.type, node.name.text);
                    const value = JSON.stringify(
                        asked.map((option) => node.templatedOption(option, this) ?? null)
                    );
                    values.set(name, (values.get(name) ?? '') + value);
                }
            }
        }
        return values;
    }

    /** The names whose values differ between the two. */
    private changedValues(before: Map<string, string>, after: Map<string, string>): Set<string> {
        const changed = new Set<string>();
        before.forEach((value, name) => after.get(name) !== value && changed.add(name));
        after.forEach((value, name) => before.get(name) !== value && changed.add(name));
        return changed;
    }

    /** Warns of each Link to a Node that no file defines, unless it is a Built-in name. */
    private checkLinks(document: StoredDocument): void {
        document.brokenLinks = document.nodes.flatMap((node) =>
            this.linksOf(node)
                .filter(({ link }) => !isNamed(link, this))
                .map(({ link, range }) => ({
                    check: 'missing-node' as const,
                    range,
                    message: `Unresolved ${kindsInWords(link)} at ${node.name.text} -> ${link.name}`,
                }))
        );
    }

    /** Checks again the other documents whose Links name one of the names. */
    private recheckLinksTo(names: Set<string>, except: string): void {
        if (names.size === 0) {
            return;
        }
        const exceptKey = this.keyOf(except);
        for (const [key, document] of this.documents) {
            if (key === exceptKey) {
                continue;
            }
            const linksToName = document.nodes.some((node) =>
                node.links.some(({ link }) =>
                    link.nodeKinds.some((type) => names.has(nameKey(type, link.name)))
                )
            );
            if (linksToName) {
                this.checkLinks(document);
                this.publish(document.uri);
            }
        }
    }
}
