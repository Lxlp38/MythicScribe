/**
 * Reads the plain text of a file into its Nodes, their Links, the findings and the marks. It
 * draws nothing and warns of nothing: the document store keeps what it gives.
 * Every range is counted from the start of the file.
 */
import type { Command, Range } from 'vscode-languageserver-types';
import { type Finding, silencedRows, type SilencedRows } from '@core/checks';
import { optionsAskedOf } from '@core/datasets/composedEnums';
import { getScribeEnumHandler } from '@core/datasets/ScribeEnum';
import { ScribeMechanicHandler } from '@core/datasets/ScribeMechanic';
import { isSoundValue } from '@core/datasets/types/Enum';
import type { Mechanic } from '@core/datasets/types/Mechanic';
import { findLinks, kindsInWords, Link, LinkFileType } from '@core/links';
import { type LineObjectKind, linesOfKeys, objectsOfMechanicLines } from '@core/mechanicLine';
import type { NodeKind } from '@core/fileType';
import {
    blankComments,
    indentPattern,
    keyRows,
    nodeKeys,
    rangesOf,
    rowAt,
    rowStart,
    startsComment,
    uncommentRows,
    Word,
} from '@core/textPlaces';
import { disabledPluginMessage, unknownNameMessage } from '@core/unknownNames';

import { getMechanicFromComment } from './comment-parser/comment-parser';
import { MobMythicNode, MythicNode } from './MythicNode';

/** What a file type needs for its Nodes to be read: its kind of Node, and its Links. */
export type NodeFileType = LinkFileType & { kind: NodeKind };

/** A kind of mark, named as in the setting that turns it on (`decorationOptions`). */
export type MarkKind =
    'delayTracking' | 'soundPlayback' | 'specificSoundPlayback' | 'createMetaskillDocumentation';

/** Something drawn on a range: a text after it, a CodeLens, or both. */
export interface NodeMark {
    kind: MarkKind;
    range: Range;
    /** The text drawn after the range. */
    after?: string;
    /** The command of the CodeLens on the range. */
    command?: Command;
}

export interface FileReading {
    nodes: MythicNode[];
    findings: Finding[];
    marks: NodeMark[];
    /** The rows that line comments cover, and the Checks they silence there. */
    silenced: SilencedRows;
}

/** A first line that turns the reading of the file off. */
const DISABLE_PARSING = '# mythicscribe-disable file-parsing';

/** Where a Node is in the text. */
interface NodePlace {
    /** Where it starts: at its description, or at its key if it has none. */
    start: number;
    key: Word;
    /** Where it ends: at the end of the last row before the next Node. */
    end: number;
}

/**
 * Each Node of a text. A Node starts at a key in the first column, with the comment rows in the
 * first column just above it, and ends where the next one starts.
 */
function nodePlaces(text: string): NodePlace[] {
    const keys = nodeKeys(text);
    const starts = keys.map(({ start }) => descriptionStart(text, start));
    return keys.map((key, index) => ({
        start: starts[index],
        key,
        end: index + 1 < keys.length ? endOfRowBefore(text, starts[index + 1]) : text.length,
    }));
}

/** Where the comment rows in the first column just above a row start, or the row if none. */
function descriptionStart(text: string, start: number): number {
    while (start > 0) {
        const above = rowStart(text, start - 1);
        if (!startsComment(text, above)) {
            break;
        }
        start = above;
    }
    return start;
}

/** Where the row before the row that starts at `start` ends, before its line break. */
function endOfRowBefore(text: string, start: number): number {
    return text[start - 2] === '\r' ? start - 2 : start - 1;
}

/** What reads a Node: its body without comments, and where that body starts in the file. */
interface NodeReader {
    node: MythicNode;
    body: string;
    bodyStart: number;
    range: (start: number, end: number) => Range;
    reading: FileReading;
    /** The top-level options that the Composed Enums ask of a Node of its kind. */
    askedOptions: string[];
}

/** Reads a file of a file type into its Nodes, Links, findings and marks. */
export function readNodes(text: string, fileType: NodeFileType, uri: string): FileReading {
    if (rowAt(text, 0) === DISABLE_PARSING) {
        return { nodes: [], findings: [], marks: [], silenced: new Map() };
    }
    const reading: FileReading = {
        nodes: [],
        findings: [],
        marks: [],
        silenced: silencedRows(text),
    };
    const range = rangesOf(text);
    readUnknownNames(text, fileType, range, reading);
    const links = findLinks(text, fileType);
    const askedOptions = optionsAskedOf(fileType.kind);
    for (const { start, key, end } of nodePlaces(text)) {
        const keyEnd = key.start + key.text.length;
        const bodyStart = keyEnd + 1;
        const node = new (fileType.kind === 'mob' ? MobMythicNode : MythicNode)(
            fileType.kind,
            uri,
            range(start, end),
            {
                text: uncommentRows(text.substring(start, key.start)),
                range: range(start, key.start),
            },
            { text: key.text, range: range(key.start, keyEnd) }
        );
        const reader: NodeReader = {
            node,
            body: blankComments(text.substring(bodyStart, end)),
            bodyStart,
            range,
            reading,
            askedOptions,
        };
        readLinks(
            reader,
            links.filter((link) => link.start >= start && link.start < end)
        );
        readBody(reader);
        reading.nodes.push(node);
    }
    return reading;
}

/**
 * Puts each Link in its Node: a template in its templates, any other in its Links. A template
 * named twice, and a name that an option whose Schema says `unique` names twice, are Findings.
 * A Link holds one name, so a line such as `- Stat FormulaKey` counts by its stat alone.
 */
function readLinks({ node, range, reading }: NodeReader, links: Link[]): void {
    const seen = new Set<string>();
    for (const link of links) {
        const { kind, name, option, unique, start, end } = link;
        const place = range(start, end);
        if (kind === 'template') {
            if (node.templates.has(name)) {
                reading.findings.push({
                    check: 'duplicate-template',
                    range: place,
                    message: `Duplicate template ${name} found in ${node.type} ${node.name.text}`,
                });
            }
            node.templates.set(name, [place]);
            continue;
        }
        const id = `${option}:${name}`;
        if (unique && seen.has(id)) {
            reading.findings.push({
                check: 'duplicate-entry',
                range: place,
                message: `Duplicate ${kindsInWords(link)} ${name} found in ${option} of ${node.type} ${node.name.text}`,
            });
        }
        seen.add(id);
        node.links.push({ link, range: place });
    }
}

// --- Names that no Dataset knows ---

/**
 * Each name on the Mechanic lines of the text that no Dataset knows is a Finding: of
 * `disabled-plugin-name` when only disabled plugins know it, else of `unknown-name`. An empty
 * name, and a name with a placeholder (`<...>`) in it, are not checked.
 */
function readUnknownNames(
    text: string,
    fileType: NodeFileType,
    range: (start: number, end: number) => Range,
    reading: FileReading
): void {
    const known = new Map<LineObjectKind, string[]>();
    const namesOf = (type: LineObjectKind) => {
        const names = known.get(type) ?? ScribeMechanicHandler.registry[type].getNames();
        known.set(type, names);
        return names;
    };
    for (const { name, type, mechanic, start, end } of objectsOfMechanicLines(
        text,
        linesOfKeys(fileType)
    )) {
        if (!type || mechanic || name === '' || name.includes('<')) {
            continue;
        }
        const plugins = ScribeMechanicHandler.registry[type].disabledPluginsOf(name);
        if (plugins.length > 0) {
            reading.findings.push({
                check: 'disabled-plugin-name',
                range: range(start, end),
                message: disabledPluginMessage(type, name, plugins),
            });
            continue;
        }
        reading.findings.push({
            check: 'unknown-name',
            range: range(start, end),
            message: unknownNameMessage(type, name, namesOf(type)),
        });
    }
}

/** What the body says besides its Links: sounds, delays, variables and the like. */
function readBody(reader: NodeReader): void {
    const { node, body } = reader;
    if (node.type === 'metaskill') {
        readLambdaMechanic(node);
    }
    if (body.trim() === '') {
        return;
    }
    readSounds(reader);
    for (const option of reader.askedOptions) {
        const value = firstEntry(body, option);
        if (value !== undefined) {
            node.options.set(option, value);
        }
    }
    switch (node.type) {
        case 'metaskill':
            readDelays(reader);
            readSkillParameters(reader);
            break;
        case 'mob': {
            const variables = readVariables(body);
            if (variables) {
                node.metadata.set('variables', variables);
            }
            break;
        }
    }
}

/**
 * The value of the first `Key: value` of the body, without the quotes around it (see
 * `unquoted`): `"FURNITURE"`, `'FURNITURE'` and `FURNITURE` all give `FURNITURE`.
 */
function firstEntry(body: string, key: string): string | undefined {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const entry = body
        .match(new RegExp(`^${indentPattern}${escaped}:\\s*(?<entry>.*)`, 'm'))
        ?.groups?.entry.trim();
    return entry === undefined ? undefined : unquoted(entry);
}

/**
 * A scalar without the quotes around it, if it has them. A `''` in single quotes is one `'`; the
 * escapes of double quotes are kept as written.
 */
function unquoted(scalar: string): string {
    const quote = scalar[0];
    if ((quote !== '"' && quote !== "'") || scalar.length < 2 || !scalar.endsWith(quote)) {
        return scalar;
    }
    const inner = scalar.slice(1, -1);
    return quote === "'" ? inner.replace(/''/g, "'") : inner;
}

/**
 * The metadata key of the definition of a metaskill's Lambda Mechanic: read through
 * `lambdaMechanicOf`, written through `setLambdaMechanic`.
 */
const LAMBDA_MECHANIC = 'lambdaMechanic';

function setLambdaMechanic(node: MythicNode, mechanic: Mechanic): void {
    node.metadata.set(LAMBDA_MECHANIC, mechanic);
}

/** The definition of the Lambda Mechanic of a Node, if it is a metaskill that defines one. */
export function lambdaMechanicOf(node: MythicNode): Mechanic | undefined {
    return node.metadata.get(LAMBDA_MECHANIC) as Mechanic | undefined;
}

/**
 * A metaskill whose description says `@mechanic` is a Lambda Mechanic too. The Node keeps its
 * definition, which the registry of mechanics pulls from the store: see `lambdaMechanicOf`.
 */
function readLambdaMechanic(node: MythicNode): void {
    const description = node.description.text;
    if (!description.includes('@mechanic')) {
        return;
    }
    const mechanic = getMechanicFromComment(description.split('@mechanic', 2)[1], {
        name: node.name.text,
        documentUri: node.uri,
    });
    if (mechanic) {
        setLambdaMechanic(node, mechanic);
    }
}

// --- Sounds ---

type SoundMap = { sound: string; pitch: string; volume: string };

/** The names of the sound mechanic and its attributes, as the mechanics are now. */
function soundMechanicInfo() {
    const mechanic = ScribeMechanicHandler.registry.mechanic.getMechanicByName('sound');
    if (!mechanic) {
        return undefined;
    }
    const attribute = (name: string) => mechanic.getAttributeByName(name);
    const namesOf = (name: string) => (attribute(name)?.name ?? []).map((n) => n.toLowerCase());
    return {
        mechanic: mechanic.name.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        sound: namesOf('sound'),
        pitch: namesOf('pitch'),
        volume: namesOf('volume'),
        defaults: {
            pitch: attribute('pitch')?.default_value || '1',
            volume: attribute('volume')?.default_value || '1',
        },
    };
}

/** Each sound mechanic offers to play its sound, and the Node to play them all. */
function readSounds({ node, body, bodyStart, range, reading }: NodeReader): void {
    const info = soundMechanicInfo();
    if (!info) {
        return;
    }
    const sounds: SoundMap[] = [];
    const regex = new RegExp(`- (?<name>${info.mechanic.join('|')}){(?<args>.*)}`, 'gm');
    for (const match of body.matchAll(regex)) {
        const args = match
            .groups!.args.split(';')
            .map((arg) => arg.split('=').map((part) => part.trim()))
            .filter(([attribute, value]) => attribute && value);
        const valueOf = (names: string[]) =>
            args.find(([attribute]) => names.includes(attribute.toLowerCase()))?.[1];
        const sound = valueOf(info.sound)?.replace(/^minecraft:/gm, '');
        const value = sound
            ? getScribeEnumHandler().getEnum('sound')?.getDataset().get(sound.toLowerCase())
            : undefined;
        const firstSound = isSoundValue(value) ? value.sounds[0] : undefined;
        if (!firstSound) {
            continue;
        }
        const pitch = Math.min(Math.max(Number.parseFloat(valueOf(info.pitch) ?? ''), 0.5), 2.0);
        const volume = Math.min(Math.max(Number.parseFloat(valueOf(info.volume) ?? ''), 0), 1);
        const soundMap = {
            sound: firstSound,
            pitch: pitch && !Number.isNaN(pitch) ? pitch.toString() : info.defaults.pitch,
            volume: volume && !Number.isNaN(volume) ? volume.toString() : info.defaults.volume,
        };
        sounds.push(soundMap);
        const start = bodyStart + match.index;
        reading.marks.push({
            kind: 'specificSoundPlayback',
            range: range(start, start + match[0].length),
            command: {
                title: `▶ Play sound`,
                command: 'MythicScribe.external.minecraftsounds.playback',
                arguments: [
                    undefined,
                    { s0: soundMap.sound, p0: soundMap.pitch, v0: soundMap.volume },
                ],
            },
        });
    }
    if (sounds.length === 0) {
        return;
    }
    node.metadata.set('soundPlayback', sounds);
    const soundList: Record<string, string> = {};
    sounds.forEach((sound, index) => {
        soundList[`s${index}`] = sound.sound;
        soundList[`p${index}`] = sound.pitch;
        soundList[`v${index}`] = sound.volume;
    });
    reading.marks.push({
        kind: 'soundPlayback',
        range: node.name.range,
        command: {
            title: `▶ Play all sounds`,
            command: 'MythicScribe.external.minecraftsounds.playback',
            arguments: [undefined, soundList],
        },
    });
}

// --- Metaskills ---

const SkillParameterRegex = /<skill\.(?<parameter>[\w_\-]+)>/gms;

/** A metaskill with parameters, and no comment to say what they are, offers to write one. */
function readSkillParameters({ node, body, reading }: NodeReader): void {
    if (lambdaMechanicOf(node)) {
        return;
    }
    const params = new Set<string>();
    for (const match of body.matchAll(SkillParameterRegex)) {
        params.add(match.groups!.parameter);
    }
    if (params.size === 0) {
        return;
    }
    reading.marks.push({
        kind: 'createMetaskillDocumentation',
        range: node.name.range,
        command: {
            title: `🛈 Create Metaskill Documentation`,
            command: 'MythicScribe.createMetaskillDocumentation',
            arguments: [params, node.description.range.start],
        },
    });
}

/** Marks each delay with the time since the start of its list. */
function readDelays({ body, bodyStart, range, reading }: NodeReader): void {
    type Delay = { integer: number; string: string; intra: number };
    const delays: Delay[] = [{ integer: 0, string: '', intra: 0 }];
    // A key ends the list.
    const regex = new RegExp(
        String.raw`(- delay ([^\s]*))|\[|\]|(^${indentPattern}[^#:\s]+:)`,
        'gm'
    );

    function findDelays(match: RegExpExecArray): boolean {
        const last = delays[delays.length - 1];
        if (match[0] === '[') {
            delays.push({ ...last });
            return false;
        } else if (match[0] === ']') {
            if (delays.length > 1) {
                delays.pop();
            }
            return false;
        } else if (match[3]) {
            delays.length = 0;
            delays.push({ integer: 0, string: '', intra: 0 });
            return false;
        } else if (!match[2]) {
            return false;
        }
        const delayString = match[2].trim();
        const delayInteger = Number.parseInt(delayString);
        if (Number.isNaN(delayInteger)) {
            last.string += (last.string.length > 0 ? '+' : '') + delayString;
        } else if (delayInteger === 0) {
            last.intra += 1;
        } else {
            last.integer += delayInteger;
            last.intra = 0;
        }
        return true;
    }

    for (const match of body.matchAll(regex)) {
        if (!findDelays(match)) {
            continue;
        }
        const lastDelay = delays[delays.length - 1];
        let text = '⟶ ';
        const status = [0, 0, 0];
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
        const start = bodyStart + match.index;
        reading.marks.push({
            kind: 'delayTracking',
            range: range(start, start + match[0].length),
            after: text,
        });
    }
}

// --- Mobs ---

const variableEntryRegex = new RegExp(String.raw`^${indentPattern}(?<variable>[\w-]+)\s*:`, 'gm');

/** The names under the first `Variables` key. */
function readVariables(body: string): Set<string> | undefined {
    const variables = keyRows(body, 'Variables')[0]?.text;
    if (variables === undefined) {
        return undefined;
    }
    return new Set(
        [...variables.matchAll(variableEntryRegex)].map((match) => match.groups!.variable)
    );
}
