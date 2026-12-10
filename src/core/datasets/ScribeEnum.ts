import { getLogger, logRejection } from '../log';
import { formatEnums } from './enumSources';
import { Attribute } from './types/Attribute';
import { EnumDatasetValue, Enum } from './types/Enum';

/**
 * Writes a colour where the cursor is and opens the colour picker. The core has no editor: the
 * extension gives it at activation, and until it does a colour Enum writes nothing.
 */
type ColorInserter = (color: string) => Promise<void>;

let insertColor: ColorInserter = () => Promise.resolve();

/** Makes the colour Enums write their colour with `inserter`: the extension calls it at activation. */
export function setColorInserter(inserter: ColorInserter): void {
    insertColor = inserter;
}

export abstract class AbstractScribeEnum {
    readonly identifier: string;
    readonly path: string;
    protected dataset: Map<string, EnumDatasetValue> = new Map<string, EnumDatasetValue>();
    protected commalist: string = '';
    protected addedAttributes: Attribute[] = [];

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
    /** Whether it holds the value now: an Enum whose values change, such as a Composed one, too. */
    has(key: string, caseInsensitive = false): boolean {
        const dataset = this.getDataset();
        return (
            dataset.has(key) ||
            (caseInsensitive &&
                Array.from(dataset.keys()).some((k) => k.toLowerCase() === key.toLowerCase()))
        );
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
    }
}

/** An Enum of a Dataset: its values are there when it is made. */
class DatasetScribeEnum extends AbstractScribeEnum {
    constructor(identifier: string, path: string, values: Enum) {
        super({ identifier, path });
        this.setDataset(values);
    }
}
class LambdaScribeEnum extends AbstractScribeEnum {
    constructor(key: string, values: string[]) {
        super({ identifier: key, path: '' });
        this.dataset = new Map(values.map((value) => [value, { description: '' }]));
        this.updateCommaList();
    }
}

/** An Enum that the code builds to a format, such as `color`: asking for its values runs it. */
class FormatEnum extends AbstractScribeEnum {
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

export class ScribeEnumHandlerImpl {
    enums = new Map<string, AbstractScribeEnum>();

    getEnum(identifier: string): AbstractScribeEnum | undefined {
        return this.enums.get(identifier.toLowerCase());
    }

    getEnumList(): string[] {
        return Array.from(this.enums.keys());
    }

    /**
     * Adds the Enum of a Dataset. When an Enum of that name is there, the values are added to
     * it, and a value it has is replaced. It throws, and changes nothing, when the values cannot
     * be read.
     */
    addEnum(identifier: string, path: string, values: Enum): void {
        const enumObject = new DatasetScribeEnum(identifier, path, values);
        const existing = this.enums.get(identifier.toLowerCase());
        if (existing) {
            getLogger().debug(`Enum ${identifier} already exists, adding new values to it instead`);
            existing.expandDataset(enumObject.getDataset());
            return;
        }
        this.enums.set(identifier.toLowerCase(), enumObject);
        getLogger().debug(`Registered Enum ${identifier}`);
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

    addFormatEnum(key: string, func: () => void) {
        const maybeEnum = this.enums.get(key.toLowerCase());
        if (maybeEnum) {
            getLogger().debug(`Format Enum ${key} already exists`);
            return maybeEnum;
        }
        const enumObject = new FormatEnum({ identifier: key.toLowerCase(), callback: func });
        this.enums.set(key.toLowerCase(), enumObject);
        getLogger().debug(`Registered Format Enum ${key}`);
        return enumObject;
    }

    emptyDatasets(): void {
        this.enums.clear();
        getLogger().debug('Emptied Enum Datasets');
    }

    initializeFormatEnums(): void {
        this.addLambdaEnum(formatEnums.Boolean, ['true', 'false']);
        // Asking for their values opens the colour picker; they have none to give.
        this.addFormatEnum(formatEnums.Color, () => {
            logRejection(insertColor('#000000'), 'Error while inserting a colour');
        });
        this.addFormatEnum(formatEnums.RGBColor, () => {
            logRejection(insertColor('255,255,255'), 'Error while inserting a colour');
        });
    }
}

let ScribeEnumHandler = new ScribeEnumHandlerImpl();
/** The Enums of the Datasets in use. */
export function getScribeEnumHandler(): ScribeEnumHandlerImpl {
    return ScribeEnumHandler;
}

/** Puts the Enums of a new set of Datasets in use, in place of the old ones. */
export function setScribeEnumHandler(handler: ScribeEnumHandlerImpl): void {
    ScribeEnumHandler = handler;
}
