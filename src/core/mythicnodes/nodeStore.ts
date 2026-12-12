/**
 * The document store: the text of each document and what was read of it, its Nodes, Findings
 * and marks, and the text alone of a document whose file type is out of use. It is the only
 * place that replaces or forgets a document. Drawing, CodeLenses, warnings, the graph, the lists
 * of names and the registry of mechanics, for the Lambda Mechanics, read from it. The extension keeps the one it uses, shows its Findings in the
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
import { type FileReading, lambdaMechanicOf, NodeFileType, NodeMark, readNodes } from './readNodes';

/** A document of Nodes, as the store reads it. */
export interface NodeFile {
    uri: string;
    fileType: NodeFileType;
    text: string;
}

/** A document whose file type is out of use: the store keeps its text alone, to read it again. */
interface KeptDocument {
    uri: string;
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

/** A kind of Node and a name. */
interface NodeName {
    type: NodeKind;
    name: string;
}

/** A name of a kind that the Composed Enums in use ask options of (`where`), with those options. */
interface AskedName extends NodeName {
    options: string[];
}

/** The values of the options asked of a name, of the Node that `getNode` finds for it. */
type AskedValues = Map<string, (string | undefined)[]>;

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

/** The names, by {@link nameKey}, of the Nodes of one list that the other has none of. */
function namesInOneOf(one: readonly MythicNode[], other: readonly MythicNode[]): Set<string> {
    const keysOf = (nodes: readonly MythicNode[]) =>
        new Set(nodes.map((node) => nameKey(node.type, node.name.text)));
    const [ones, others] = [keysOf(one), keysOf(other)];
    return new Set([
        ...[...ones].filter((name) => !others.has(name)),
        ...[...others].filter((name) => !ones.has(name)),
    ]);
}

/** Whether two lists of values, or two lacks of a Node, are the same. */
function sameValues(
    before: readonly (string | undefined)[] | undefined,
    after: readonly (string | undefined)[] | undefined
): boolean {
    if (!before || !after) {
        return before === after;
    }
    return before.length === after.length && before.every((value, i) => value === after[i]);
}

/** A key of {@link NodeStore.keyOf}, and that of each folder it is under. */
export function withFolders(key: string): string[] {
    const keys: string[] = [];
    for (let at = key; at; at = at.slice(0, Math.max(0, at.lastIndexOf('/')))) {
        keys.push(at);
    }
    return keys;
}

/** Whether a key of {@link NodeStore.keyOf} is one of `folders`, or under one, as a folder. */
export function atOrUnder(key: string, folders: ReadonlySet<string>): boolean {
    return withFolders(key).some((at) => folders.has(at));
}

export class NodeStore implements NodeLookup, LambdaMechanicLookup {
    /** The documents, by {@link keyOf} their URI. */
    private documents = new Map<string, StoredDocument>();
    /**
     * The documents whose file type is out of use, by {@link keyOf} their URI: no Nodes, marks or
     * Findings, only the text that {@link readAllAgain} reads once their file type is back.
     */
    private kept = new Map<string, KeptDocument>();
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

    /**
     * The URIs of the documents at one of the URIs or under it, as a folder: those whose file type
     * is out of use too.
     */
    urisUnder(folderUris: readonly string[]): string[] {
        const folders = new Set(folderUris.map((uri) => this.keyOf(uri).replace(/\/$/, '')));
        return [...this.documents, ...this.kept]
            .filter(([key]) => atOrUnder(key, folders))
            .map(([, { uri }]) => uri);
    }

    /** Whether the store holds no document at all, nor the text of one whose file type is out of use. */
    isEmpty(): boolean {
        return this.documents.size === 0 && this.kept.size === 0;
    }

    /** Whether the store holds a document, or the text of one whose file type is out of use. */
    holds(uri: string): boolean {
        const key = this.keyOf(uri);
        return this.documents.has(key) || this.kept.has(key);
    }

    /**
     * The URI and the text under which the store read a document, whose file type is in use:
     * `undefined` for one it does not hold.
     */
    documentAt(uri: string): { uri: string; text: string } | undefined {
        return this.documents.get(this.keyOf(uri));
    }

    /**
     * Reads the text of a document and keeps it in place of what was read before. The other
     * documents are checked again where they link to a name that it changed (`namesChangedBy`).
     */
    replaceDocument(uri: string, fileType: NodeFileType, text: string): void {
        const reading = readNodes(text, fileType, uri);
        const changed = this.namesChangedBy(uri, reading.nodes, () => {
            const stored = this.remove(uri);
            if (stored && stored.uri !== uri) {
                this.options.findings?.forget(stored.uri);
            }
            const document = this.add(uri, text, reading);
            this.checkLinks(document);
            this.publish(document.uri);
        });
        this.recheckLinksTo(changed, uri);
    }

    /**
     * Keeps the text of a document whose file type is out of use, in place of the text kept before,
     * so that its file type brings back the newest. A document the store does not keep so is left
     * as it is, and its text is not asked. It says whether the store keeps the document.
     */
    keepText(uri: string, text: () => string): boolean {
        const key = this.keyOf(uri);
        if (!this.kept.has(key)) {
            return false;
        }
        this.kept.set(key, { uri, text: text() });
        return true;
    }

    /**
     * Forgets everything, the documents kept included, and reads each document, checking the Links
     * once all are read.
     */
    replaceAll(documents: NodeFile[]): void {
        this.forgetAll();
        const added = documents.map(({ uri, fileType, text }) =>
            this.add(uri, text, readNodes(text, fileType, uri))
        );
        for (const document of added) {
            this.checkLinks(document);
            this.publish(document.uri);
        }
    }

    /**
     * Reads every document again, with the file type that its URI has now, and checks the Links
     * once all are read: what a new set of Datasets asks. A document open in the editor is read
     * from the text that `openText` gives, else from the text the store keeps: no disk is read. A
     * document whose URI has no file type of Nodes now keeps its text alone, with no Nodes, marks
     * or Findings, and is read again from it, as the others, once a file type is back.
     */
    readAllAgain(
        fileTypeOf: (uri: string) => NodeFileType | undefined,
        openText: (uri: string) => string | undefined = () => undefined
    ): void {
        const documents: NodeFile[] = [];
        const kept: KeptDocument[] = [];
        for (const { uri, text } of [...this.documents.values(), ...this.kept.values()]) {
            const fileType = fileTypeOf(uri);
            if (fileType) {
                documents.push({ uri, fileType, text: openText(uri) ?? text });
            } else {
                kept.push({ uri, text });
            }
        }
        this.replaceAll(documents);
        for (const document of kept) {
            this.kept.set(this.keyOf(document.uri), document);
        }
    }

    /**
     * Forgets a document: its Nodes, marks, CodeLenses and warnings together. The other documents
     * are checked again where they link to a name that it changed (`namesChangedBy`).
     */
    forgetDocument(uri: string): void {
        const changed = this.namesChangedBy(uri, [], () => {
            const stored = this.remove(uri);
            this.options.findings?.forget(stored?.uri ?? uri);
        });
        this.recheckLinksTo(changed, uri);
    }

    forgetAll(): void {
        for (const { uri } of this.documents.values()) {
            this.remove(uri);
        }
        this.kept.clear();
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

    private add(uri: string, text: string, reading: FileReading): StoredDocument {
        const document: StoredDocument = { uri, text, ...reading, brokenLinks: [] };
        this.documents.set(this.keyOf(uri), document);
        for (const node of document.nodes) {
            addTo(this.named, nameKey(node.type, node.name.text), node);
            const mechanic = lambdaMechanicOf(node);
            mechanic?.name.forEach((name) => addTo(this.lambdas, name.toLowerCase(), mechanic));
        }
        return document;
    }

    /**
     * Takes a document out of the store, and gives what it kept of it: nothing for one whose file
     * type is out of use, whose text it forgets.
     */
    private remove(uri: string): StoredDocument | undefined {
        const key = this.keyOf(uri);
        this.kept.delete(key);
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

    /**
     * Makes a change of a document that leaves it with the Nodes `after`, and gives the names
     * that came or went with it, and those whose Node, as `getNode` finds it, has a new value of
     * an option that a Composed Enum asks (`where`): whether the Enum holds them can change, as
     * `isNamed` reads it. Only the names of the document can find another Node after the change,
     * so only they, and the names whose templates lead to one of them, are compared.
     */
    private namesChangedBy(
        uri: string,
        after: readonly MythicNode[],
        change: () => void
    ): Set<string> {
        const before = this.nodesIn([uri]);
        const changed = namesInOneOf(before, after);
        const asked = this.namesBuiltOn([...before, ...after]);
        const valuesBefore = this.askedValues(asked);
        change();
        const valuesAfter = this.askedValues(asked);
        for (const name of asked.keys()) {
            if (!sameValues(valuesBefore.get(name), valuesAfter.get(name))) {
                changed.add(name);
            }
        }
        return changed;
    }

    /**
     * The names of the Nodes, and the names whose Node builds on one of them through its
     * templates, as `templatedOption` follows them: those of a kind that the Composed Enums in
     * use ask options of, by {@link nameKey}. None when the Nodes are of no such kind.
     */
    private namesBuiltOn(nodes: readonly MythicNode[]): Map<string, AskedName> {
        const askedOf = new Map<NodeKind, string[]>();
        const optionsOf = (type: NodeKind): string[] => {
            const options = askedOf.get(type) ?? optionsAskedOf(type);
            askedOf.set(type, options);
            return options;
        };
        const queue: NodeName[] = nodes
            .filter((node) => optionsOf(node.type).length > 0)
            .map((node) => ({ type: node.type, name: node.name.text }));
        const found = new Map<string, AskedName>();
        if (queue.length === 0) {
            return found;
        }
        // The names whose Node names each template, of the kinds asked.
        const builtOn = new Map<string, NodeName[]>();
        for (const [held] of this.named.values()) {
            if (held.templates.size > 0 && optionsOf(held.type).length > 0) {
                for (const [template] of held.templates) {
                    addTo(builtOn, nameKey(held.type, template), {
                        type: held.type,
                        name: held.name.text,
                    });
                }
            }
        }
        for (let next = queue.pop(); next; next = queue.pop()) {
            const key = nameKey(next.type, next.name);
            if (!found.has(key)) {
                found.set(key, { ...next, options: optionsOf(next.type) });
                queue.push(...(builtOn.get(key) ?? []));
            }
        }
        return found;
    }

    /** The values of the options asked of each name, of the Node that `getNode` finds now. */
    private askedValues(names: Map<string, AskedName>): AskedValues {
        const values: AskedValues = new Map();
        for (const [key, { type, name, options }] of names) {
            const node = this.getNode(type, name);
            if (node) {
                values.set(
                    key,
                    options.map((option) => node.templatedOption(option, this))
                );
            }
        }
        return values;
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
