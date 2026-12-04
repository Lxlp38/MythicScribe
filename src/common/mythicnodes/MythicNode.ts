import * as vscode from 'vscode';
import pLimit from 'p-limit';
import { getScribeEnumHandler } from '@common/datasets/ScribeEnum';
import { EnumDatasetValue } from '@common/datasets/types/Enum';
import { MythicMechanic, ScribeMechanicHandler } from '@common/datasets/ScribeMechanic';
import { scribeCodeLensProvider as nodeLens } from '@common/providers/codeLensProvider';
import { getFileType, FileTypeInfoMap } from '@common/fileType';
import { findLinks, isNamed, kindsOf, Link } from '@common/links';

import {
    createNodeDiagnostic,
    NodeDiagnostic,
    NodeRawDiagnostic,
    NodeDiagnosticCollection,
} from '../providers/diagnosticProvider';
import { getLogger } from '../providers/loggerProvider';
import { ConfigProvider } from '../providers/configProvider';
import { timeCounter } from '../utils/timeUtils';
import { registryKey } from '../objectInfos';
import { nodeDecorations, updateActiveEditorDecorations } from './utils/NodeDecorations';
import { DocumentDataMap, DocumentDataNode } from './utils/NodeDataStructures';
import { getMechanicFromComment } from './comment-parser/comment-parser';

export type NodeEntry = Map<string, MythicNode>;
/** The places of the Links to each Node of a kind, by name. */
type NodeLinks = Map<string, vscode.Range[]>;

type CompactNodeReference = { name: string; range: vscode.Range };

type SoundMap = {
    sound: string;
    pitch?: string;
    volume?: string;
};

interface NodeBaseElement {
    text: string | undefined;
    range: vscode.Range;
}

interface NodeElement extends NodeBaseElement {
    text: string;
}

enum ParserIntructions {
    // Disable parsing for the file
    DISABLE_PARSING = '# mythicscribe-disable file-parsing',
}

const NodeRegex =
    /(?<descriptionkey>(?<description>(?:^#.*$\r?\n\r?)*)^(?<key>[\w\-\_]+):)(?<body>(?:.*(?:\r?\n\r?(?!((^#.*$\r?\n\r?)*)^([\w\-\_]+):))?)*)/gm;

const soundMechanicInfo = {
    mechanic: [] as string[],
    sound: [] as string[],
    pitch: [] as string[],
    volume: [] as string[],
    defaults: {
        sound: '',
        pitch: '',
        volume: '',
    },
};

export class MythicNode implements DocumentDataNode {
    templates: NodeLinks = new Map<string, vscode.Range[]>();
    /** Its Links to other Nodes, by kind of Node. Templates are in `templates` instead. */
    links: Partial<Record<registryKey, NodeLinks>> = {};
    /** Each of its Links but templates, with its place, for the warnings. */
    linkPlaces: { link: Link; range: vscode.Range }[] = [];
    metadata = new Map<string, unknown>();

    constructor(
        public registry: MythicNodeRegistry,
        public document: vscode.TextDocument,
        public range: vscode.Range,
        public description: NodeBaseElement,
        public name: NodeElement,
        public body: NodeBaseElement,
        /** Its Links, as the links module finds them in the text of its document. */
        links: Link[] = []
    ) {
        this.processDescription();
        this.addLinks(links);

        if (!this.body.text) {
            return;
        }

        // Remove comments from the body text
        this.body.text = this.body.text
            .split('\n')
            .map((line) => line.replace(/(^|\s)\s*#.*/m, ''))
            .join('\n');

        this.readBody(this.body.text);

        body.text = undefined;
    }

    protected processDescription(): void {
        this.description.text = this.description.text?.replace(/^#/gm, '');
    }

    get hash(): string {
        return `${this.document.uri.toString()}#${this.range.start.line}`;
    }

    public normalizeRelativeRange(range: vscode.Range): vscode.Range {
        const newStart = this.body.range.start.line + range.start.line;
        const newEnd = this.body.range.start.line + range.end.line;
        const newRange = new vscode.Range(
            newStart,
            range.start.character,
            newEnd,
            range.end.character
        );
        return newRange;
    }

    protected calculateRelativeRangeFromBody(body: string, match: RegExpExecArray): vscode.Range {
        const matchStart = match.index;
        const matchText = match[0];
        const matchEnd = matchStart + matchText.length;

        const lines = body.split('\n');
        let startLine = 0;
        let startPos = matchStart;
        let endLine = 0;
        let endPos = matchEnd;

        // Calculate start line and position
        for (; startLine < lines.length; startLine++) {
            const lineLength = lines[startLine].length + 1; // +1 for newline

            if (startPos < lineLength) {
                break;
            }
            startPos -= lineLength;
        }

        // Calculate end line and position
        endLine = startLine;
        endPos = startPos + matchText.length;

        for (; endLine < lines.length; endLine++) {
            const lineLength = lines[endLine].length + 1;

            if (endPos <= lineLength) {
                break;
            }
            endPos -= lineLength;
        }

        // Ensure we don't go beyond document bounds
        startLine = Math.min(startLine, lines.length - 1);
        endLine = Math.min(endLine, lines.length - 1);

        // Ensure positions are within line bounds
        startPos = Math.min(startPos, lines[startLine].length);
        endPos = Math.min(endPos, lines[endLine].length);

        return new vscode.Range(startLine, startPos, endLine, endPos);
    }

    private addLink(registry: registryKey, name: string, range: vscode.Range): void {
        const names = (this.links[registry] ??= new Map());
        if (!names.has(name)) {
            names.set(name, []);
        }
        names.get(name)!.push(range);
    }

    private addLinks(links: Link[]): void {
        const seen = new Set<string>();
        for (const link of links) {
            const { kind, registry, name, option, start, end } = link;
            const range = new vscode.Range(
                this.document.positionAt(start),
                this.document.positionAt(end)
            );
            if (kind === 'template') {
                if (this.templates.has(name)) {
                    createNodeDiagnostic(NodeRawDiagnostic)(
                        this,
                        range,
                        `Duplicate template ${name} found in ${this.registry.type} ${this.name.text}`,
                        vscode.DiagnosticSeverity.Warning
                    );
                }
                this.templates.set(name, [range]);
                continue;
            }
            const id = `${option}:${name}`;
            if (option && this.uniqueOptions.includes(option) && seen.has(id)) {
                createNodeDiagnostic(NodeRawDiagnostic)(
                    this,
                    range,
                    `Duplicate ${registry} ${name} found in ${option} of ${this.registry.type} ${this.name.text}`,
                    vscode.DiagnosticSeverity.Warning
                );
            }
            seen.add(id);
            this.linkPlaces.push({ link, range });
            // A drop may name a droptable too: the graph shows whichever a file defines.
            kindsOf(link).forEach((kind) => this.addLink(kind, name, range));
        }
    }

    /** What the body says besides its Links: sounds, delays, variables and the like. */
    protected readBody(body: string): void {
        this.matchSounds(body);
    }

    // A getter, as the constructor reads it before a subclass could set a field.
    /** The options that should not name the same thing twice. */
    protected get uniqueOptions(): string[] {
        return [];
    }

    // Match all sound mechanics so that the decoration can be added
    private matchSounds(body: string) {
        const soundMechanics = this.matchSimpleMechanics(body, soundMechanicInfo.mechanic);
        for (const mechanic of soundMechanics) {
            const sound = mechanic.args
                .find((arg) => soundMechanicInfo.sound.includes(arg.attribute.trim().toLowerCase()))
                ?.value.replace(/^minecraft:/gm, '');
            if (!sound) {
                continue;
            }
            const firstsound = (
                getScribeEnumHandler().getEnum('sound')?.getDataset().get(sound.toLowerCase()) as
                    (EnumDatasetValue & { sounds: string[] }) | undefined
            )?.sounds[0];
            if (!firstsound) {
                continue;
            }
            const pitchTemp = mechanic.args.find((arg) =>
                soundMechanicInfo.pitch.includes(arg.attribute.trim().toLowerCase())
            )?.value;
            const pitch = pitchTemp
                ? Math.min(Math.max(parseFloat(pitchTemp), 0.5), 2.0)
                : undefined;

            const volumeTemp = mechanic.args.find((arg) =>
                soundMechanicInfo.volume.includes(arg.attribute.trim().toLowerCase())
            )?.value;
            const volume = volumeTemp
                ? Math.min(Math.max(parseFloat(volumeTemp), 0), 1)
                : undefined;

            const soundMap = {
                sound: firstsound || soundMechanicInfo.defaults.sound,
                pitch: pitch && !isNaN(pitch) ? pitch.toString() : soundMechanicInfo.defaults.pitch,
                volume:
                    volume && !isNaN(volume)
                        ? volume.toString()
                        : soundMechanicInfo.defaults.volume,
            };
            if (!this.metadata.has('soundPlayback')) {
                this.metadata.set('soundPlayback', []);
            }
            (this.metadata.get('soundPlayback') as SoundMap[]).push(soundMap);

            nodeDecorations.addNodeDecoration(
                this,
                mechanic.range,
                'specificSoundPlayback',
                undefined,
                {
                    range: mechanic.range,
                    isResolved: true,
                    command: {
                        title: `▶ Play sound`,
                        command: 'MythicScribe.external.minecraftsounds.playback',
                        arguments: [
                            undefined,
                            {
                                s0: soundMap.sound,
                                p0: soundMap.pitch,
                                v0: soundMap.volume,
                            },
                        ],
                    },
                }
            );
        }

        const soundPlaybacks = this.metadata.get('soundPlayback') as SoundMap[] | undefined;
        if (!soundPlaybacks || soundPlaybacks.length === 0) {
            return;
        }
        const soundList: Record<string, string> = {};
        soundPlaybacks.forEach((sound, index) => {
            soundList[`s${index}`] = sound.sound || soundMechanicInfo.defaults.sound;
            soundList[`p${index}`] = sound.pitch || soundMechanicInfo.defaults.pitch;
            soundList[`v${index}`] = sound.volume || soundMechanicInfo.defaults.volume;
        });
        nodeDecorations.addNodeDecoration(this, this.name.range, 'soundPlayback', undefined, {
            range: this.name.range,
            isResolved: true,
            command: {
                title: `▶ Play all sounds`,
                command: 'MythicScribe.external.minecraftsounds.playback',
                arguments: [undefined, soundList],
            },
        });
    }

    protected matchSingleEntry(
        body: string,
        regex: RegExp = /^\s*Entry:\s*(?<entry>.*)/m
    ): CompactNodeReference | undefined {
        const matches = body.matchAll(regex);
        if (!matches) {
            return undefined;
        }
        let match: RegExpExecArray | undefined;
        for (const m of matches) {
            match = m;
            break;
        }
        if (match && match.groups && match.groups.entry) {
            const range = this.calculateRelativeRangeFromBody(body, match);
            return {
                name: match.groups.entry.trim(),
                range,
            };
        }
        return undefined;
    }
    private matchSimpleMechanics(
        body: string,
        names: string[]
    ): { name: string; range: vscode.Range; args: { attribute: string; value: string }[] }[] {
        const acc: ReturnType<typeof this.matchSimpleMechanics> = [];
        const regex = new RegExp(`- (?<name>${names.join('|')}){(?<args>.*)}`, 'gm');
        const matches = body.matchAll(regex);
        for (const match of matches) {
            const range = this.normalizeRelativeRange(
                this.calculateRelativeRangeFromBody(body, match)
            );
            const name = match.groups!.name;
            const args: { attribute: string; value: string }[] = [];
            match.groups!.args?.split(';').map((arg) => {
                const [attribute, value] = arg.split('=').map((s) => s.trim());
                if (attribute && value) {
                    args.push({ attribute, value });
                }
            });
            acc.push({ name, range, args });
        }
        return acc;
    }

    public getTemplatedMetadata<T>(target: string): T | undefined {
        if (this.metadata.has(target)) {
            return this.metadata.get(target) as T;
        }
        for (const template of Array.from(this.templates).reverse()) {
            const templateNode = this.registry.getNode(template[0]);
            if (templateNode) {
                const metadata = templateNode.getTemplatedMetadata<T>(target);
                if (metadata) {
                    return metadata;
                }
            }
        }
        return undefined;
    }
}

const SkillParameterRegex = /<skill\.(?<parameter>[\w_\-]+)>/gms;

// A metaskill: whether it is a spell, its delays, and the documentation of its parameters.
export class MetaskillMythicNode extends MythicNode {
    protected override readBody(body: string): void {
        super.readBody(body);

        const spell = this.matchSingleEntry(body, /^\s*Spell:\s*(?<entry>.*)/gm);
        if (spell && spell.name.toLowerCase() === 'true') {
            this.metadata.set('spell', true);
        }

        if (ConfigProvider.registry.decorationOptions.get('delayTracking')) {
            this.matchDelays(body);
        }

        if (!this.metadata.has('lambdaMechanic')) {
            const skillParameters = body.matchAll(SkillParameterRegex);
            if (skillParameters) {
                const params: Set<string> = new Set();
                for (const match of skillParameters) {
                    const placeholder = match.groups?.parameter;
                    if (placeholder) {
                        params.add(placeholder);
                    }
                }
                if (params.size > 0) {
                    nodeDecorations.addNodeDecoration(
                        this,
                        this.name.range,
                        'createMetaskillDocumentation',
                        undefined,
                        {
                            range: this.name.range,
                            isResolved: true,
                            command: {
                                title: `🛈 Create Metaskill Documentation`,
                                command: 'MythicScribe.createMetaskillDocumentation',
                                arguments: [params, this.description.range.start],
                            },
                        }
                    );
                }
            }
        }
    }

    protected override processDescription(): void {
        super.processDescription();
        if (this.description.text?.includes('@mechanic')) {
            const parseableComment = this.description.text.split('@mechanic', 2);
            const mechanic = getMechanicFromComment(parseableComment[1], {
                name: this.name.text,
                documentUri: this.document.uri,
            });
            if (mechanic) {
                this.metadata.set(
                    'lambdaMechanic',
                    new MythicMechanic(mechanic, ScribeMechanicHandler.registry.mechanic)
                );
            }
        }
    }

    private matchDelays(body: string): void {
        type delay = { integer: number; string: string; intra: number };
        const delays: delay[] = [{ integer: 0, string: '', intra: 0 }];
        const regex = /(- delay ([^\s]*))|\[|\]|(^\s*[^#:\s]+:)/gm;
        const matches = body.matchAll(regex);

        function findDelays(match: RegExpExecArray): boolean {
            if (match[0] === '[') {
                delays.push({
                    integer: delays[delays.length - 1].integer,
                    string: delays[delays.length - 1].string,
                    intra: delays[delays.length - 1].intra,
                });
                return false;
            } else if (match[0] === ']') {
                if (delays.length === 1) {
                    return false;
                }
                delays.pop();
                return false;
            } else if (match[3]) {
                delays.length = 0;
                delays.push({
                    integer: 0,
                    string: '',
                    intra: 0,
                });
                return false;
            } else if (!match[2]) {
                return false;
            }

            const delayString = match[2].trim();
            const delayInteger = parseInt(delayString);

            if (isNaN(delayInteger)) {
                delays[delays.length - 1].string +=
                    (delays[delays.length - 1].string.length > 0 ? '+' : '') + delayString;
            } else {
                if (delayInteger === 0) {
                    delays[delays.length - 1].intra += 1;
                } else {
                    delays[delays.length - 1].integer += delayInteger;
                    delays[delays.length - 1].intra = 0;
                }
            }
            return true;
        }

        for (const match of matches) {
            if (!findDelays(match)) {
                continue;
            }
            const lastDelay = delays[delays.length - 1];

            let text = '⟶ ';
            let status = [0, 0, 0];
            if (lastDelay.integer > 0) {
                text += lastDelay.integer;
                status[0] = 1;
            }
            if (lastDelay.string.length > 0) {
                if (status[0] === 1) {
                    text += '+';
                }
                text += lastDelay.string;
                status[1] = 1;
            }
            if (lastDelay.intra > 0) {
                if (status[0] === 1 || status[1] === 1) {
                    text += ' ticks and ';
                }
                text += `${lastDelay.intra} intraticks`;
                status[2] = 1;
            } else {
                text += ' ticks';
            }

            if (status.every((s) => s === 0)) {
                continue;
            }

            nodeDecorations.addNodeDecoration(
                this,
                this.normalizeRelativeRange(this.calculateRelativeRangeFromBody(body, match)),
                'delayTracking',
                {
                    renderOptions: {
                        after: {
                            contentText: text,
                        },
                    },
                }
            );
        }
    }
}

const variablesRegex =
    /^\r?\n?(?<indent>\s*)Variables:\r?\n(?<variables>((\k<indent> +.*\r?\n)|(\s*?\r?\n)|^\s*#.*)*)/m;
const variableEntryRegex = /^\s*(?<variable>[\w\-_]+)\s*:/gm;

export class MobMythicNode extends MythicNode {
    protected override readBody(body: string): void {
        super.readBody(body);

        const variables = this.matchVariables(body);
        if (variables) {
            this.metadata.set('variables', variables);
        }
    }

    private matchVariables(body: string) {
        const variableBody = body.match(variablesRegex);
        if (!variableBody) {
            return;
        }
        const templateVariables: Set<string> = new Set();
        const variables = variableBody.groups?.variables.matchAll(variableEntryRegex);
        if (variables) {
            for (const variable of variables) {
                const variableName = variable.groups?.variable;
                if (variableName) {
                    templateVariables.add(variableName);
                }
            }
        }
        return templateVariables;
    }

    get variables(): Set<string> {
        return this.fetchVariables(new Set());
    }

    /** `seen` has the mobs on the way here: two can be templates of each other. */
    private fetchVariables(seen: Set<MobMythicNode>): Set<string> {
        const fetchedVariables = new Set<string>();
        if (seen.has(this)) {
            return fetchedVariables;
        }
        seen.add(this);

        const thisVariables = this.metadata.get('variables') as Set<string> | undefined;
        if (thisVariables) {
            thisVariables.forEach((variable) => {
                fetchedVariables.add(variable);
            });
        }

        for (const templateNode of this.templates) {
            const template = MythicNodeHandler.registry.mob.getNode(templateNode[0]);
            if (template) {
                const templateVariables = (template as MobMythicNode).fetchVariables(seen);
                if (templateVariables) {
                    templateVariables.forEach((variable) => {
                        fetchedVariables.add(variable);
                    });
                }
            }
        }
        return fetchedVariables;
    }

    get missingVariables(): Set<string> {
        const variables = this.variables;
        const thisVariables = this.metadata.get('variables') as Set<string> | undefined;
        thisVariables?.forEach((thisVariable) => {
            variables.delete(thisVariable);
        });
        return variables;
    }
}

export class ItemMythicNode extends MythicNode {
    protected override readBody(body: string): void {
        super.readBody(body);

        const type = this.matchSingleEntry(body, /^\s*Type:\s*(?<entry>.*)/gm);
        if (type && ['block', 'furniture'].includes(type.name.toLowerCase())) {
            this.metadata.set('type', type.name.toLowerCase());
        }
    }
}

// A stat, whose parent stats are its templates.
export class StatMythicNode extends MythicNode {
    protected override get uniqueOptions(): string[] {
        return ['TriggerStats'];
    }
}

export class RandomSpawnMythicNode extends MythicNode {
    protected override get uniqueOptions(): string[] {
        return ['Type', 'Types'];
    }
}

const mockRange = new vscode.Range(0, 0, 0, 0);
export class MockMythicNode extends MythicNode {
    constructor(registry: MythicNodeRegistry, name: string, creator: MythicNode) {
        const document = vscode.workspace.textDocuments[0];
        const range = creator.range;
        const description = {
            text: undefined,
            range: mockRange,
        };
        const body = {
            text: undefined,
            range: mockRange,
        };
        const mockName = {
            text: name,
            range: creator.name.range,
        };
        super(registry, document, range, description, mockName, body);
    }
    override get hash(): string {
        return `Mock:${this.name.text}@${this.registry.type}`;
    }
}

export class MythicNodeRegistry {
    readonly type: registryKey;
    documentDataMap = new DocumentDataMap<MythicNode>();

    constructor(
        registry: keyof typeof MythicNodeHandler.registry,
        private clazz: typeof MythicNode = MythicNode
    ) {
        this.type = registry;
    }

    registerNode(node: MythicNode): void {
        const documentUri = node.document.uri.toString();
        this.documentDataMap.get(documentUri).addNode(node);
        getLogger().trace(
            `Registered ${this.type} ${node.name.text} in ${node.document.uri.toString()}`
        );
    }

    getNode(name: string): MythicNode | undefined {
        return this.documentDataMap.nodes.get(name);
    }

    /** Whether a file defines the Node. */
    hasNode(name: string): boolean {
        return this.documentDataMap.nodes.has(name);
    }

    getNodes(): NodeEntry {
        return this.documentDataMap.nodes;
    }

    getNodeValues(): MythicNode[] {
        return Array.from(this.documentDataMap.nodes.values());
    }

    clearNodes(): void {
        this.documentDataMap.clear();
    }

    scanDocument(document: vscode.TextDocument): void {
        if (document.lineAt(0).text === ParserIntructions.DISABLE_PARSING) {
            getLogger().debug(`Parsing disabled for ${document.uri.toString()}`);
            return;
        }
        const text = document.getText();
        const fileType = FileTypeInfoMap[this.type];
        const links = fileType ? findLinks(text, fileType) : [];
        for (const match of text.matchAll(NodeRegex)) {
            const description = match.groups?.description || '';
            const key = match.groups!.key;
            const body = match.groups?.body || '';

            const matchStart = document.positionAt(match.index);
            const matchKeyStart = document.positionAt(match.index + description.length);
            const matchBodyStart = document.positionAt(
                match.index + description.length + key.length
            );
            const matchEnd = document.positionAt(match.index + match[0].length);

            const node = new this.clazz(
                this,
                document,
                new vscode.Range(matchStart, matchEnd),
                {
                    text: description,
                    range: new vscode.Range(matchStart, matchKeyStart),
                },
                {
                    text: key,
                    range: new vscode.Range(matchKeyStart, matchBodyStart),
                },
                {
                    text: body,
                    range: new vscode.Range(matchBodyStart, matchEnd),
                },
                links.filter(
                    ({ start }) => start >= match.index && start < match.index + match[0].length
                )
            );
            this.registerNode(node);
        }
    }

    updateDocument(document: vscode.TextDocument): void {
        this.clearDocument(document.uri);
        this.scanDocument(document);
        if (!ConfigProvider.registry.diagnosticsPolicy.get('enabled')) {
            return;
        }
        this.checkForBrokenLinks(document.uri);
        this.updateDiagnostics(document.uri);
    }

    updateDiagnostics(uri: vscode.Uri) {
        NodeDiagnosticCollection.set(uri, this.documentDataMap.get(uri.toString()).diagnostics);
    }

    clearDocument(uri: vscode.Uri): void {
        this.documentDataMap.clearDocument(uri.toString());
        nodeDecorations.resetCacheForDocument(uri);
        nodeLens.clearCodeLensesForDocument(uri);
    }

    /** Warns of each Link to a Node that no file defines, unless it is a Built-in name. */
    checkForBrokenLinks(uri: vscode.Uri): void {
        const nodes = this.documentDataMap.get(uri.toString()).nodes;
        if (!nodes) {
            return;
        }
        for (const node of nodes.values()) {
            for (const { link, range } of node.linkPlaces) {
                if (isNamed(link, (kind, name) => MythicNodeHandler.registry[kind].hasNode(name))) {
                    continue;
                }
                createNodeDiagnostic(NodeDiagnostic)(
                    node,
                    range,
                    `Unresolved ${link.registry} at ${node.name.text} -> ${link.name}`,
                    vscode.DiagnosticSeverity.Warning
                );
            }
        }
    }
}

function updateGlobalVariables() {
    const soundMechanic = ScribeMechanicHandler.registry.mechanic.getMechanicByName('sound');
    if (soundMechanic) {
        for (const name of soundMechanic.name) {
            soundMechanicInfo.mechanic.push(name);
        }

        const soundAttribute = soundMechanic.getAttributeByName('sound');
        soundMechanicInfo.defaults.sound =
            soundAttribute?.default_value || 'entity.zombie.attack_iron_door';
        for (const sound of soundAttribute?.name || []) {
            soundMechanicInfo.sound.push(sound);
        }

        const volumeAttribute = soundMechanic.getAttributeByName('volume');
        soundMechanicInfo.defaults.volume = volumeAttribute?.default_value || '1';
        for (const volume of volumeAttribute?.name || []) {
            soundMechanicInfo.volume.push(volume);
        }

        const pitchAttribute = soundMechanic.getAttributeByName('pitch');
        soundMechanicInfo.defaults.pitch = pitchAttribute?.default_value || '1';
        for (const pitch of pitchAttribute?.name || []) {
            soundMechanicInfo.pitch.push(pitch);
        }
    }
}

export namespace MythicNodeHandler {
    export const registry: Record<registryKey, MythicNodeRegistry> = {
        metaskill: new MythicNodeRegistry('metaskill', MetaskillMythicNode),
        mob: new MythicNodeRegistry('mob', MobMythicNode),
        item: new MythicNodeRegistry('item', ItemMythicNode),
        droptable: new MythicNodeRegistry('droptable'),
        stat: new MythicNodeRegistry('stat', StatMythicNode),
        pin: new MythicNodeRegistry('pin'),
        placeholder: new MythicNodeRegistry('placeholder'),
        randomspawn: new MythicNodeRegistry('randomspawn', RandomSpawnMythicNode),
        equipmentset: new MythicNodeRegistry('equipmentset'),
        archetype: new MythicNodeRegistry('archetype'),
        talenttree: new MythicNodeRegistry('talenttree'),
        reagent: new MythicNodeRegistry('reagent'),
        experiencecurve: new MythicNodeRegistry('experiencecurve'),
        experiencesource: new MythicNodeRegistry('experiencesource'),
        point: new MythicNodeRegistry('point'),
        menu: new MythicNodeRegistry('menu'),
        achievement: new MythicNodeRegistry('achievement'),
        enchantment: new MythicNodeRegistry('enchantment'),
    };

    export function getRegistry(key: keyof typeof registry): MythicNodeRegistry {
        return registry[key];
    }

    export function clearNodes(): void {
        for (const key in registry) {
            MythicNodeHandler.registry[key as keyof typeof registry].clearNodes();
        }
    }

    type ProcessFileResult = [registryKey, vscode.TextDocument] | null;
    async function processFile(uri: vscode.Uri): Promise<ProcessFileResult> {
        const type = getFileType(uri)?.registry;
        if (!type) {
            return null;
        }
        const openedFile = await vscode.workspace.openTextDocument(uri);
        return [type, openedFile];
    }

    export async function scanAllDocuments(): Promise<void> {
        clearNodes();
        updateGlobalVariables();

        const time = timeCounter();
        getLogger().debug('Scanning all documents');

        // Find the relevant documents
        const include =
            (ConfigProvider.registry.fileParsingPolicy.get('parsingGlobPattern') as
                string | undefined) || '**/*.{yaml,yml}';

        const exclude = ConfigProvider.registry.fileParsingPolicy.get('excludeGlobPattern') as
            string | undefined;

        getLogger().debug(`Parsing files with include: ${include} and exclude: ${exclude}`);

        time.step();
        const files = await vscode.workspace.findFiles(
            include,
            exclude && exclude !== '' ? exclude : undefined
        );
        getLogger().log(
            `Document Find Time: ${time.step()} ms`,
            vscode.LogLevel.Debug,
            'Time Report'
        );

        // Process all files, filtering out those that are not relevant and opening up the rest
        const limitAmount = ConfigProvider.registry.fileParsingPolicy.get(
            'parallelParsingLimit'
        ) as number;
        if (limitAmount <= 0) {
            getLogger().warn('File Parsing disabled because parallelParsingLimit is set to <=0');
            return;
        }
        const limit = pLimit(limitAmount);

        const tasks = files.map((file) => limit(() => processFile(file)));
        const results = await Promise.allSettled(tasks);
        getLogger().debug(`Found ${results.length} files`);
        const openedFiles = results
            .filter((result) => result.status === 'fulfilled')
            .map((result) => result.value)
            .filter((result) => result !== null);
        getLogger().debug(`Opened ${openedFiles.length} files`);
        const rejected = results.filter((result) => result.status === 'rejected');
        if (rejected.length > 0) {
            getLogger().debug(`Failed to open ${rejected.length} files`);
            rejected.forEach((rejection, index) =>
                getLogger().debug(`Reason ${index}: ${rejection.reason}`)
            );
        }
        getLogger().log(
            `Document Open Time: ${time.step()} ms`,
            vscode.LogLevel.Debug,
            'Time Report'
        );

        // Scan all opened files
        for (const [type, file] of openedFiles) {
            registry[type].scanDocument(file);
        }
        getLogger().log(
            `Document Scan Time: ${time.step()} ms`,
            vscode.LogLevel.Debug,
            'Time Report'
        );

        if (ConfigProvider.registry.diagnosticsPolicy.get('enabled')) {
            for (const [type, file] of openedFiles) {
                registry[type].checkForBrokenLinks(file.uri);
                registry[type].updateDiagnostics(file.uri);
            }
            getLogger().log(
                `Document Node Check Time: ${time.step()} ms`,
                vscode.LogLevel.Debug,
                'Time Report'
            );
        }

        getLogger().log(
            `Total Time for File Parsing: ${time.stop()}`,
            vscode.LogLevel.Debug,
            'Time Report'
        );
        getLogger().debug('Finished scanning all documents');
        updateActiveEditorDecorations();
    }
}
