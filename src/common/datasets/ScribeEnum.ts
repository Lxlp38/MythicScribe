import * as vscode from 'vscode';
import { PromiseCallbackProvider } from '@common/providers/callbackProvider';
import { getMinecraftVersion } from '@common/providers/configProvider';
import { fetchJsonFromURL, fetchJsonFromLocalFile } from '@common/utils/uriutils';
import { HangingObject } from '@common/utils/HangingObject';

import { ScribeCloneableFile } from './ScribeCloneableFile';
import { parseCustomEnum } from './customDatasetParser';
import { getLogger, logRejection } from '../providers/loggerProvider';
import { insertColor } from '../color/insertColor';
import { localEnums, scriptedEnums } from './enumSources';
import { timeCounter } from '../utils/timeUtils';
import { Attribute } from './types/Attribute';
import { EnumDatasetValue, Enum } from './types/Enum';
import { atlasDataNode } from './AtlasNode';
import { AbstractAtlasNodeImpl, AtlasFileNodeImpl } from './types/AtlasNode';

const enumLoadedEventEmitter = new vscode.EventEmitter<AbstractScribeEnum>();
export const onEnumLoaded = enumLoadedEventEmitter.event;

export abstract class AbstractScribeEnum {
    readonly identifier: string;
    readonly path: string;
    protected dataset: Map<string, EnumDatasetValue> = new Map<string, EnumDatasetValue>();
    protected commalist: string = '';
    protected addedAttributes: Attribute[] = [];
    // Settled once loading ends, failed or not; already settled for an Enum that does not load.
    private loading: Promise<void> = Promise.resolve();

    constructor({ identifier, path }: { identifier: string; path: string }) {
        this.identifier = identifier;
        this.path = path;
    }

    updateCommaList(): void {
        this.commalist = Array.from(this.dataset.keys()).join(',');
    }
    getCommaList(): string {
        return this.commalist;
    }
    getDataset(): Map<string, EnumDatasetValue> {
        return this.dataset;
    }
    has(key: string, caseInsensitive = false): boolean {
        return (
            this.dataset.has(key) ||
            (caseInsensitive &&
                Array.from(this.dataset.keys()).some((k) => k.toLowerCase() === key.toLowerCase()))
        );
    }
    async waitForDataset(): Promise<Map<string, EnumDatasetValue>> {
        await this.loading;
        return this.getDataset();
    }
    /**
     * Loads the values from {@link fetchDataset}. When that fails, the error is logged, and the
     * Enum keeps what it has and is announced as loaded, so that no one waiting for it waits
     * forever.
     */
    load(): void {
        this.loading = this.loadDataset();
    }
    private async loadDataset(): Promise<void> {
        try {
            const data = await this.fetchDataset();
            if (data) {
                this.setDataset(data);
            }
        } catch (error) {
            getLogger().error(error, `Couldn't load the Enum ${this.identifier} from ${this.path}`);
            this.updateCommaList();
            this.announceLoaded();
        }
    }
    /** The values an Enum loads; none for an Enum that has them from the start. */
    protected fetchDataset(): Promise<Enum | Enum[] | undefined> {
        return Promise.resolve(undefined);
    }
    getAttributes(): Attribute[] {
        return this.addedAttributes;
    }
    setDataset(data: Enum | Enum[]): void {
        this.dataset = new Map(Object.entries(data));
        this.finalizeDataset();
    }
    expandDataset(data: Map<string, EnumDatasetValue>): void {
        getLogger().debug(`Expanding Enum ${this.identifier} with ${data.size} entries`);
        data.forEach((value, key) => {
            this.dataset.set(key, value);
        });
        this.finalizeDataset();
    }
    finalizeDataset(): void {
        const attributeMap = new Map<string, Attribute>();
        this.dataset.forEach((value) => {
            if (value.name) {
                value.name.forEach((name) => {
                    this.dataset.set(name, value);
                });
            }
            if (value.attributes) {
                for (const attribute of value.attributes) {
                    attributeMap.set(attribute.name.join(','), attribute);
                }
            }
        });
        this.updateCommaList();
        if (attributeMap.size > 0) {
            this.addedAttributes = Array.from(attributeMap.values());
            getLogger().debug(`Enum ${this.identifier} added ${attributeMap.size} attributes`);
        }
        getLogger().debug(
            `Mapped Enum ${this.identifier.toLowerCase()}`,
            'with',
            this.getDataset().size.toString(),
            'entries'
        );
        // getLogger().trace(
        //     `Enum ${this.identifier} Dataset:`,
        //     JSON.stringify(Object.fromEntries(this.getDataset()))
        // );
        this.announceLoaded();
    }
    private announceLoaded(): void {
        enumLoadedEventEmitter.fire(this);
        getScribeEnumHandler().enumCallback.run(this.identifier, this);
    }
}

export class StaticScribeEnum extends AbstractScribeEnum {
    protected override async fetchDataset(): Promise<Enum> {
        const data = await fetchJsonFromLocalFile<Enum>(vscode.Uri.parse(this.path));
        return parseCustomEnum(data, this.path);
    }
}
class FileScribeEnum extends AbstractScribeEnum {
    private readonly file: ScribeCloneableFile<Enum>;
    constructor({
        context,
        atlasNode,
    }: {
        context: vscode.ExtensionContext;
        atlasNode: AtlasFileNodeImpl;
    }) {
        const localPath = vscode.Uri.joinPath(context.extensionUri, atlasNode.path);
        super({ identifier: atlasNode.identifier, path: localPath.fsPath });
        this.file = new ScribeCloneableFile<Enum>(context, atlasNode);
    }
    protected override fetchDataset(): Promise<Enum[]> {
        return this.file.get();
    }
}
export class WebScribeEnum extends AbstractScribeEnum {
    protected override async fetchDataset(): Promise<Enum> {
        const data = await fetchJsonFromURL<Enum>(this.path);
        return parseCustomEnum(data ?? {}, this.path);
    }
}
class LambdaScribeEnum extends AbstractScribeEnum {
    constructor(key: string, values: string[]) {
        super({ identifier: key, path: '' });
        this.dataset = new Map(values.map((value) => [value, { description: '' }]));
        this.updateCommaList();
    }
}

class ScriptedEnum extends AbstractScribeEnum {
    private callback: () => Map<string, EnumDatasetValue> | void;
    constructor({
        identifier,
        callback,
    }: {
        identifier: string;
        callback: () => Map<string, EnumDatasetValue> | void;
    }) {
        super({ identifier, path: '' });
        this.callback = callback;
    }
    override getDataset(): Map<string, EnumDatasetValue> {
        const ret = this.callback();
        if (ret) {
            return ret;
        }
        return new Map();
    }
}

function generateVolatileEnumAtlasNodes(version?: string) {
    const targetVersion = version || getMinecraftVersion();
    return atlasDataNode.getNode('versions')?.getNode(targetVersion)?.getFiles() || [];
}

export class ScribeEnumHandlerImpl {
    enums = new Map<string, AbstractScribeEnum>();
    enumCallback = new PromiseCallbackProvider<string, AbstractScribeEnum>();

    public context = new HangingObject<vscode.ExtensionContext>();

    loadEnumDatasets(): void {
        this.emptyDatasets();
        const time = timeCounter();
        const targetVersion = getMinecraftVersion();
        getLogger().debug('Loading Enum Datasets. Target Minecraft Version:', targetVersion);

        localEnums.forEach((item) => {
            this.addAtlasNodeEnum(FileScribeEnum, item);
        });

        const volatileFiles = generateVolatileEnumAtlasNodes(targetVersion);

        volatileFiles.forEach((item) => {
            this.addAtlasNodeEnum(FileScribeEnum, item);
        });

        this.initializeScriptedEnums();
        getLogger().debug('Loaded Enum Datasets in', time.stop());
    }

    getEnum(identifier: string): AbstractScribeEnum | undefined {
        return this.enums.get(identifier.toLowerCase());
    }

    getEnumList(): string[] {
        return Array.from(this.enums.keys());
    }

    addAtlasNodeEnum(
        oclass: new (params: {
            context: vscode.ExtensionContext;
            atlasNode: AtlasFileNodeImpl;
        }) => AbstractScribeEnum,
        atlasNode: AtlasFileNodeImpl
    ) {
        const enumObject = new oclass({
            atlasNode,
            context: this.context.value,
        });
        this.handleNewEnum(enumObject, atlasNode.identifier);
    }

    addEnum(
        oclass: new (params: {
            identifier: string;
            path: string;
            context: vscode.ExtensionContext;
            atlasNode?: AbstractAtlasNodeImpl;
        }) => AbstractScribeEnum,
        identifier: string,
        path: string
    ) {
        const enumObject = new oclass({
            identifier,
            path,
            context: this.context.value,
        });
        this.handleNewEnum(enumObject, identifier);
    }

    private handleNewEnum(enumObject: AbstractScribeEnum, identifier: string) {
        enumObject.load();
        if (this.enums.has(identifier.toLowerCase())) {
            getLogger().debug(`Enum ${identifier} already exists, adding new values to it instead`);
            logRejection(
                this.expandEnum(identifier, enumObject),
                `Couldn't add the values of ${enumObject.path} to the Enum ${identifier}`
            );
            return;
        }
        this.enums.set(identifier.toLowerCase(), enumObject);
        getLogger().debug(`Registered Enum ${identifier}`);
    }

    async expandEnum(identifier: string, enumObject: AbstractScribeEnum) {
        const existing = this.enums.get(identifier.toLowerCase())!;
        const newDataset = await enumObject.waitForDataset();
        existing.expandDataset(newDataset);
    }

    addLambdaEnum(key: string, values: string[]) {
        const maybeEnum = this.enums.get(key.toLowerCase());
        if (maybeEnum) {
            getLogger().debug(`Lambda Enum ${key} already exists`);
            return maybeEnum;
        }
        const enumObject = new LambdaScribeEnum(key.toLowerCase(), values);
        this.enums.set(key.toLowerCase(), enumObject);
        getLogger().debug(`Registered Lambda Enum ${key}`);
        return enumObject;
    }

    addScriptedEnum(key: string, func: () => void) {
        const maybeEnum = this.enums.get(key.toLowerCase());
        if (maybeEnum) {
            getLogger().debug(`Scripted Enum ${key} already exists`);
            return maybeEnum;
        }
        const enumObject = new ScriptedEnum({ identifier: key.toLowerCase(), callback: func });
        this.enums.set(key.toLowerCase(), enumObject);
        getLogger().debug(`Registered Scripted Enum ${key}`);
        return enumObject;
    }

    emptyDatasets(): void {
        this.enums.clear();
        getLogger().debug('Emptied Enum Datasets');
    }

    initializeScriptedEnums(): void {
        this.addLambdaEnum(scriptedEnums.Boolean, ['true', 'false']);
        // Asking for their values opens the colour picker; they have none to give.
        this.addScriptedEnum(scriptedEnums.Color, () => {
            logRejection(insertColor(), 'Error while inserting a colour');
        });
        this.addScriptedEnum(scriptedEnums.RGBColor, () => {
            logRejection(insertColor(undefined, '255,255,255'), 'Error while inserting a colour');
        });
    }
}

let ScribeEnumHandler: ScribeEnumHandlerImpl | undefined;
export function getScribeEnumHandler(): ScribeEnumHandlerImpl {
    if (!ScribeEnumHandler) {
        ScribeEnumHandler = new ScribeEnumHandlerImpl();
    }
    return ScribeEnumHandler;
}
