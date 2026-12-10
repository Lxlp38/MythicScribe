import {
    type CompletionItem,
    CompletionItemKind,
    InsertTextFormat,
} from 'vscode-languageserver-types';
import { getScribeEnumHandler, AbstractScribeEnum } from '@core/datasets/ScribeEnum';

import { getListedValues, getListedValuesKey, isBoolean } from './attributeValues';
import { attributeSpecialValues, scriptedEnums } from './enumSources';
import { getLogger } from '../log';
import { getSettings } from '../settings';
import { Mechanic } from './types/Mechanic';
import { Attribute } from './types/Attribute';
import type { EnumDatasetValue } from './types/Enum';
import { ObjectType } from './types/ObjectType';
import { MECHANIC_FOLDERS } from './publishedDatasets';
import { retriggerCompletionsCommand } from '../completionCommands';

export type MechanicDataset = Mechanic[];

class MechanicContainer {
    values: MythicMechanic[] = [];
    nameMap: Map<string, MythicMechanic> = new Map();
    classMap: Map<string, MythicMechanic> = new Map();
    /** The Mechanic that each name offers, by the name in lower case, with the name as written. */
    offered: Map<string, { mechanic: MythicMechanic; name: string }> = new Map();
    /**
     * The completions of the offered names, made at the first request once the Mechanics are
     * added: whether a Mechanic gets braces depends on the Attributes it inherits, which a
     * registry loaded after it may hold.
     */
    completions: CompletionItem[] | undefined = undefined;

    clear() {
        this.values = [];
        this.nameMap.clear();
        this.classMap.clear();
        this.offered.clear();
        this.completions = undefined;
    }
}

/**
 * Where the registry of mechanics finds the Lambda Mechanics: the store of the metaskills that
 * define them, which `activate` gives it. Each is a definition, as the comment gives it: the
 * registry builds its own Mechanic from it.
 */
export interface LambdaMechanicLookup {
    /** The definition of the Lambda Mechanic of a name, such as `skill:Foo`, in any case. */
    lambdaMechanic(name: string): Mechanic | undefined;
    /** The definition of each Lambda Mechanic. */
    lambdaMechanics(): Mechanic[];
}

/** The Lambda Mechanics that the registries pull: none until `activate` gives the store. */
let lambdaLookup: LambdaMechanicLookup = {
    lambdaMechanic: () => undefined,
    lambdaMechanics: () => [],
};

/** Sets where the registry of mechanics finds the Lambda Mechanics: the extension's store. */
export function setLambdaMechanics(lookup: LambdaMechanicLookup): void {
    lambdaLookup = lookup;
}

/** The values of the Enum that gives a mechanic its names. */
function getNamesOf(mechanic: Mechanic): Map<string, EnumDatasetValue> {
    return (
        getScribeEnumHandler()
            .getEnum(mechanic.names ?? '')
            ?.getDataset() ?? new Map()
    );
}

export abstract class AbstractScribeMechanicRegistry {
    readonly type: ObjectType = ObjectType.MECHANIC;
    /** The folder of the Datasets of the registry, if it has its own. */
    readonly folder: string | undefined = undefined;
    /** Whether the metaskills' Lambda Mechanics are of the registry. */
    protected readonly pullsLambdaMechanics: boolean = false;

    private mechanics: MechanicContainer = new MechanicContainer();
    /** The Mechanics of Custom datasets: a name of theirs is shared with none. */
    private customMechanics: Set<MythicMechanic> = new Set();
    /**
     * The Mechanic that the registry built from the definition of each Lambda Mechanic: a new
     * registry builds its own, with the Enums of its set of Datasets.
     */
    private lambdaBuilt: WeakMap<Mechanic, MythicMechanic> = new WeakMap();
    /** The mechanics that an Enum gives names to. */
    private enumNamed: Mechanic[] = [];
    /** What they are by each of those names, in lower case. */
    private byEnumName: Map<string, MythicMechanic> = new Map();
    /**
     * The Mechanics of disabled plugins, left out: their names are kept for the Check
     * `disabled-plugin-name` alone, and give no completion, hover or attribute.
     */
    private disabled: Mechanic[] = [];

    get mechanicCompletions() {
        this.mechanics.completions ??= [...this.mechanics.offered.values()].map(
            ({ mechanic, name }) => mechanicCompletion(mechanic, name)
        );
        const completions = [...this.mechanics.completions];
        addMechanicCompletions(this.getMechanicsNamedByEnums(), completions);
        addMechanicCompletions(this.lambdaMechanics(), completions);
        return completions;
    }

    get mechanicClasses(): string[] {
        return Array.from(this.mechanics.classMap.keys());
    }

    /**
     * Adds the Mechanics of a built-in Dataset, those of disabled Plugins left out but for their
     * names ({@link disabledPluginsOf}). A name that a built-in Mechanic of another plugin has
     * becomes a Shared name; any other name or class that the registry has already is theirs from
     * now on. It throws, and adds none, when one of them cannot be read.
     */
    addMechanic(...mechanic: Mechanic[]): void {
        this.add(mechanic, false);
    }

    /**
     * Adds the Mechanics of a Custom dataset, as {@link addMechanic} does, but a name that they
     * take is theirs alone, even a Shared name.
     */
    addCustomMechanic(...mechanic: Mechanic[]): void {
        this.add(mechanic, true);
    }

    private add(mechanic: Mechanic[], custom: boolean): void {
        // Read here, so that a Mechanic without names or class throws before any is added, or
        // kept as one of a disabled plugin.
        const read = mechanic.map((m) => ({
            names: m.name.map((name) => ({ name, lowerName: name.toLowerCase() })),
            className: m.class.toLowerCase(),
            m,
        }));
        const enabled = read.filter(({ m }) => getSettings().isPluginEnabled(m.plugin));
        const added = enabled.map((each) => ({
            ...each,
            mythicMechanic: new MythicMechanic(each.m, this),
        }));
        this.disabled.push(...read.filter((each) => !enabled.includes(each)).map(({ m }) => m));
        for (const { mythicMechanic, names, className, m } of added) {
            this.mechanics.values.push(mythicMechanic);
            if (custom) {
                this.customMechanics.add(mythicMechanic);
            }
            if (m.names) {
                this.enumNamed.push(m);
            }
            for (const { name, lowerName } of names) {
                const meaning = custom
                    ? mythicMechanic
                    : this.sharedWith(this.mechanics.nameMap.get(lowerName), mythicMechanic, name);
                this.mechanics.nameMap.set(lowerName, meaning);
                this.offer(meaning, lowerName);
            }
            this.mechanics.classMap.set(className, mythicMechanic);
        }
        const uniquePlugins = Array.from(new Set(mechanic.map((m) => m.plugin))).sort((a, b) =>
            a.localeCompare(b)
        );
        getLogger().debug(
            `Added ${mechanic.length} ${this.type}s. The registering Plugins are: ${uniquePlugins.join(', ')}`
        );
    }

    /**
     * What a name means once a built-in Mechanic takes it from what it meant: the Mechanic, shared
     * with the built-in Mechanics of other plugins that had it. One of the same plugin, or of a
     * Custom dataset, gives the name up.
     */
    private sharedWith(
        held: MythicMechanic | undefined,
        mechanic: MythicMechanic,
        name: string
    ): MythicMechanic {
        if (!held || this.customMechanics.has(held)) {
            return mechanic;
        }
        const others = held.mechanics().filter(({ plugin }) => plugin !== mechanic.plugin);
        if (others.length === 0) {
            return mechanic;
        }
        const heldName = held.name.find((other) => other.toLowerCase() === name.toLowerCase());
        return new SharedMechanic(heldName ?? name, [...others, mechanic], this);
    }

    /** Offers the Mechanic by the name, in place of what was offered by it. */
    private offer(mechanic: MythicMechanic, lowerName: string): void {
        const name = mechanic.name.find((own) => own.toLowerCase() === lowerName)!;
        this.mechanics.offered.set(lowerName, { mechanic, name });
        this.mechanics.completions = undefined;
    }

    getMechanics(): MythicMechanic[] {
        return [...this.mechanics.values, ...this.lambdaMechanics()];
    }

    /** Every name that the registry knows, those that Enums give included. */
    getNames(): string[] {
        return [...this.getMechanics(), ...this.getMechanicsNamedByEnums()].flatMap(
            ({ name }) => name
        );
    }

    getMechanicByName(name: string): MythicMechanic | undefined {
        const lowerName = name.toLowerCase();
        if (this.mechanics.nameMap.has(lowerName)) {
            return this.mechanics.nameMap.get(lowerName);
        }
        return this.lambdaMechanicByName(lowerName) ?? this.getMechanicByEnumName(lowerName);
    }

    /** The Enum is read each time, so that the names follow its values, whenever they come. */
    private getMechanicByEnumName(lowerName: string): MythicMechanic | undefined {
        for (const mechanic of this.enumNamed) {
            for (const [value, { description }] of getNamesOf(mechanic)) {
                if (value.toLowerCase() !== lowerName) {
                    continue;
                }
                let named = this.byEnumName.get(lowerName);
                if (!named) {
                    const texts = [description, mechanic.description].filter(Boolean);
                    named = new MythicMechanic(
                        { ...mechanic, name: [lowerName], description: texts.join('\n\n') },
                        this
                    );
                    this.byEnumName.set(lowerName, named);
                }
                return named;
            }
        }
        return undefined;
    }

    private getMechanicsNamedByEnums(): MythicMechanic[] {
        return this.enumNamed
            .flatMap((mechanic) => [...getNamesOf(mechanic).keys()])
            .map((name) => name.toLowerCase())
            .filter((name) => !this.mechanics.nameMap.has(name))
            .map((name) => this.getMechanicByEnumName(name)!);
    }

    /**
     * The disabled plugins that have a Mechanic of the name, in any case, sorted: none when no
     * disabled plugin has it. Those that an Enum names are read each time, as in
     * {@link getMechanicByName}.
     */
    disabledPluginsOf(name: string): string[] {
        const lowerName = name.toLowerCase();
        const has = (mechanic: Mechanic) =>
            mechanic.name.some((own) => own.toLowerCase() === lowerName) ||
            [...getNamesOf(mechanic).keys()].some((value) => value.toLowerCase() === lowerName);
        const plugins = new Set(this.disabled.filter(has).map(({ plugin }) => plugin));
        return [...plugins].sort((a, b) => a.localeCompare(b));
    }

    getMechanicByClass(name: string): MythicMechanic | undefined {
        const lowerName = name.toLowerCase();
        if (this.mechanics.classMap.has(lowerName)) {
            return this.mechanics.classMap.get(lowerName);
        }
        return this.lambdaMechanics().find(
            (mechanic) => mechanic.class.toLowerCase() === lowerName
        );
    }

    /** The Lambda Mechanics that the store holds now, if they are of the registry. */
    private lambdaMechanics(): MythicMechanic[] {
        if (!this.pullsLambdaMechanics) {
            return [];
        }
        return lambdaLookup.lambdaMechanics().map((definition) => this.lambdaBuiltFrom(definition));
    }

    private lambdaMechanicByName(lowerName: string): MythicMechanic | undefined {
        const definition = this.pullsLambdaMechanics && lambdaLookup.lambdaMechanic(lowerName);
        return definition ? this.lambdaBuiltFrom(definition) : undefined;
    }

    /** The registry's own Mechanic of a definition, built the first time it is asked. */
    private lambdaBuiltFrom(definition: Mechanic): MythicMechanic {
        let mechanic = this.lambdaBuilt.get(definition);
        if (!mechanic) {
            mechanic = new MythicMechanic(definition, this);
            this.lambdaBuilt.set(definition, mechanic);
        }
        return mechanic;
    }

    emptyDatasets() {
        this.mechanics.clear();
        this.customMechanics.clear();
        this.enumNamed = [];
        this.byEnumName.clear();
        this.disabled = [];
        this.lambdaBuilt = new WeakMap();
    }
}
class ScribeMechanicRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.MECHANIC;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.mechanic;
    protected override readonly pullsLambdaMechanics: boolean = true;
}
class ScribeAuraComponentRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.AURACOMPONENT;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.auracomponent;
}
class ScribeTargeterRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.TARGETER;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.targeter;
}
class ScribeConditionRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.CONDITION;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.condition;
}
class ScribeInlineConditionRegistry extends ScribeConditionRegistry {
    override readonly type: ObjectType = ObjectType.INLINECONDITION;
    override getMechanics(): MythicMechanic[] {
        return ScribeMechanicHandler.registry.condition.getMechanics();
    }
    override getMechanicByName(name: string): MythicMechanic | undefined {
        return ScribeMechanicHandler.registry.condition.getMechanicByName(name);
    }
    override getNames(): string[] {
        return ScribeMechanicHandler.registry.condition.getNames();
    }
    override disabledPluginsOf(name: string): string[] {
        return ScribeMechanicHandler.registry.condition.disabledPluginsOf(name);
    }
    override getMechanicByClass(name: string): MythicMechanic | undefined {
        return ScribeMechanicHandler.registry.condition.getMechanicByClass(name);
    }
    // Its Mechanics are those of the conditions.
    override readonly folder: string | undefined = undefined;
}
class ScribeTriggerRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.TRIGGER;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.trigger;
}
class ScribeAITargetRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.AITARGET;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.aitarget;
}
class ScribeAIGoalRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.AIGOAL;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.aigoal;
}
class ScribeConsumeEffectRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.CONSUMEEFFECT;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.consumeeffect;
}

export class MythicMechanic {
    readonly registry: AbstractScribeMechanicRegistry;

    readonly plugin: string;
    readonly class: string;
    readonly extends?: string;
    readonly implements?: string[];
    readonly name: string[];
    readonly description: string | null;
    readonly link: string;
    readonly author?: string;

    protected myAttributes: MythicAttribute[] = [];
    protected attributes: MythicAttribute[] = [];
    protected attributesNameMap: Map<string, MythicAttribute> = new Map();

    private hasAlreadyInheritedAttributes: boolean = false;

    public enumAddedAttributesCache: string[] = [];

    constructor(mechanic: Mechanic, registry: AbstractScribeMechanicRegistry) {
        this.registry = registry;
        this.plugin = mechanic.plugin;
        this.class = mechanic.class;
        this.extends = mechanic.extends;
        this.implements = mechanic.implements;
        this.name = mechanic.name;
        this.description = mechanic.description;
        this.link = mechanic.link;
        this.author = mechanic.author;
        mechanic.attributes.forEach((a) => this.addAttribute(a));
        this.myAttributes = this.attributes;
    }

    /** The Mechanics that a line naming this one could mean: itself, or those of a Shared name. */
    public mechanics(): readonly MythicMechanic[] {
        return [this];
    }

    public getMyAttributes(): MythicAttribute[] {
        return this.myAttributes;
    }

    public getAttributes(): MythicAttribute[] {
        if (!this.hasAlreadyInheritedAttributes) {
            this.inheritAttributes();
        }
        return this.attributes;
    }

    public addAttribute(attribute: Attribute) {
        const newAttribute = new MythicAttribute(attribute, this);
        this.attributes.push(newAttribute);
        this.addAttributeToNameMap(newAttribute);
    }

    public getAttributeByName(name: string): MythicAttribute | undefined {
        if (!this.hasAlreadyInheritedAttributes) {
            this.inheritAttributes();
        }
        return this.attributesNameMap.get(name.trim().toLowerCase());
    }

    public inheritAttributes() {
        if (this.hasAlreadyInheritedAttributes) {
            return;
        }
        if (!this.extends) {
            this.finalizeAttributes();
            return;
        }

        let parentMechanic: MythicMechanic | undefined;
        if (this.extends.includes(':')) {
            const extendKeys = this.extends.split(':');
            const parentRegistryKey = extendKeys[0];
            const parentRegistry =
                ScribeMechanicHandler.registry[
                    parentRegistryKey.toLowerCase() as keyof typeof ScribeMechanicHandler.registry
                ];
            parentMechanic = parentRegistry.getMechanicByClass(extendKeys[1]);
        } else {
            parentMechanic = this.registry.getMechanicByClass(this.extends);
        }

        if (!parentMechanic) {
            this.finalizeAttributes();
            return;
        }
        let parentMechanicAttributes = parentMechanic.getAttributes();
        parentMechanicAttributes = parentMechanicAttributes.filter(
            (attr) => attr.inheritable !== false
        );
        this.attributes = this.attributes.concat(parentMechanicAttributes);
        this.finalizeAttributes();
    }

    private finalizeAttributes() {
        this.attributes.forEach((attr) => {
            this.addAttributeToNameMap(attr);
        });
        this.hasAlreadyInheritedAttributes = true;
    }

    private addAttributeToNameMap(attribute: MythicAttribute) {
        attribute.name.forEach((name) => {
            if (this.attributesNameMap.has(name.toLowerCase())) {
                return;
            }
            this.attributesNameMap.set(name.toLowerCase(), attribute);
        });
    }
}

/**
 * What a Shared name means: the built-in Mechanics of the plugins that share it, in the order
 * they were added. It has the attributes of all of them, the first of each name.
 */
class SharedMechanic extends MythicMechanic {
    private readonly shared: readonly MythicMechanic[];

    constructor(name: string, shared: MythicMechanic[], registry: AbstractScribeMechanicRegistry) {
        const extended = new Set(shared.map((mechanic) => mechanic.extends));
        super(
            {
                plugin: joinedPlugins(shared),
                class: shared.map((mechanic) => mechanic.class).join(', '),
                extends: extended.size === 1 ? shared[0].extends : undefined,
                name: [name],
                description: shared
                    .map(({ plugin, description }) => `${plugin}: ${description}`)
                    .join('\n\n'),
                link: shared[0].link,
                attributes: [],
            },
            registry
        );
        this.shared = shared;
    }

    override mechanics(): readonly MythicMechanic[] {
        return this.shared;
    }

    override getMyAttributes(): MythicAttribute[] {
        return firstOfEachName(this.shared.flatMap((mechanic) => mechanic.getMyAttributes()));
    }

    override getAttributes(): MythicAttribute[] {
        return firstOfEachName(this.shared.flatMap((mechanic) => mechanic.getAttributes()));
    }

    override getAttributeByName(name: string): MythicAttribute | undefined {
        return this.shared
            .map((mechanic) => mechanic.getAttributeByName(name))
            .find((attribute) => attribute !== undefined);
    }

    override inheritAttributes() {
        this.shared.forEach((mechanic) => mechanic.inheritAttributes());
    }
}

/** The plugins of the Mechanics, in alphabetical order: `A and B`, `A, B and C`. */
function joinedPlugins(mechanics: readonly MythicMechanic[]): string {
    const plugins = [...new Set(mechanics.map(({ plugin }) => plugin))].sort((a, b) =>
        a.localeCompare(b)
    );
    const last = plugins.pop()!;
    return plugins.length > 0 ? `${plugins.join(', ')} and ${last}` : last;
}

/** The attributes, without those whose first name an earlier one has. */
function firstOfEachName(attributes: MythicAttribute[]): MythicAttribute[] {
    const seen = new Set<string>();
    return attributes.filter(({ name }) => {
        const key = name[0]?.toLowerCase();
        if (key === undefined) {
            return true;
        }
        if (seen.has(key)) {
            return false;
        }
        seen.add(key);
        return true;
    });
}

export class MythicAttribute {
    readonly mechanic: MythicMechanic;
    readonly name: string[];
    /** The type to show: the Java class, or else the type. */
    readonly displayType?: string;
    /** The name of its Enum, in lower case, as the Dataset gives it, whether it is loaded or not. */
    readonly enumName?: string;
    readonly enum?: AbstractScribeEnum;
    readonly description: string | null;
    readonly link: string;
    readonly default_value: string | null;
    readonly inheritable: boolean;
    readonly specialValue?: attributeSpecialValues;

    constructor(attribute: Attribute, mechanic: MythicMechanic) {
        this.mechanic = mechanic;
        this.name = attribute.name;
        this.displayType = attribute.codeType ?? attribute.type;
        this.description = attribute.description;
        this.default_value = attribute.default_value;

        this.link = attribute.link ? attribute.link : mechanic.link;
        this.inheritable = attribute.inheritable ?? true;

        const enumName = (attribute.enum ?? attribute.of)?.toLowerCase();
        this.enumName = enumName;
        if (enumName && enumName in attributeSpecialValues) {
            this.specialValue =
                attributeSpecialValues[enumName as keyof typeof attributeSpecialValues];
            getLogger().trace(
                `Attribute ${this.name[0]} from mechanic ${this.mechanic.class} has special value ${enumName}`
            );
            return;
        }

        this.enum = this.findEnum(attribute, enumName);
        this.addEnumAttributesToMechanic(this.enum, mechanic);
    }

    private findEnum(attribute: Attribute, enumName?: string): AbstractScribeEnum | undefined {
        const handler = getScribeEnumHandler();
        if (enumName) {
            return handler.getEnum(enumName);
        }
        if (attribute.values) {
            return handler.addLambdaEnum(getListedValuesKey(attribute), getListedValues(attribute));
        }
        if (isBoolean(attribute)) {
            return handler.getEnum(scriptedEnums.Boolean);
        }
        return undefined;
    }

    private addEnumAttributesToMechanic(
        scribeEnum: AbstractScribeEnum | undefined,
        mechanic: MythicMechanic
    ) {
        if (!scribeEnum) {
            return;
        }
        const attributes = scribeEnum.getAttributes();
        if (attributes.length === 0) {
            return;
        }
        if (mechanic.enumAddedAttributesCache.includes(scribeEnum.identifier)) {
            getLogger().debug(
                `Enum ${scribeEnum.identifier} has already added attributes to the mechanic ${mechanic.class}`
            );
            return;
        }
        mechanic.enumAddedAttributesCache.push(scribeEnum.identifier);
        scribeEnum.getAttributes().forEach((attr) => mechanic.addAttribute(attr));
    }
}

function createRegistries() {
    return {
        mechanic: new ScribeMechanicRegistry(),
        targeter: new ScribeTargeterRegistry(),
        condition: new ScribeConditionRegistry(),
        inlinecondition: new ScribeInlineConditionRegistry(),
        trigger: new ScribeTriggerRegistry(),
        aitarget: new ScribeAITargetRegistry(),
        aigoal: new ScribeAIGoalRegistry(),
        consumeeffect: new ScribeConsumeEffectRegistry(),

        auracomponent: new ScribeAuraComponentRegistry(),
    };
}

/**
 * Whether the parent that an `extends` names is of a registry that exists: one with a registry,
 * as `targeter:Foo`, or one without, as `Foo`, which is of the Mechanic's own.
 */
export function extendsKnownRegistry(parent: string): boolean {
    return (
        !parent.includes(':') ||
        Object.hasOwn(ScribeMechanicHandler.registry, parent.split(':')[0].toLowerCase())
    );
}

export const ScribeMechanicHandler = {
    /** The registries of the Datasets in use. A new set of Datasets replaces them all. */
    registry: createRegistries(),

    /** Puts empty registries in use, for a new set of Datasets, in place of the old ones. */
    replaceRegistries() {
        ScribeMechanicHandler.registry = createRegistries();
    },

    finalize() {
        this.finalizeAllAttributes();
    },

    finalizeAllAttributes() {
        Object.values(ScribeMechanicHandler.registry).forEach((registry) =>
            registry.getMechanics().forEach((mechanic) => mechanic.inheritAttributes())
        );
        getLogger().debug('Finalized all Mechanic Attributes');
    },

    emptyDatasets() {
        Object.values(ScribeMechanicHandler.registry).forEach((registry) =>
            registry.emptyDatasets()
        );
        getLogger().debug('Mechanic Datasets emptied');
    },
};

function addMechanicCompletions(mechanicList: MythicMechanic[], completionItems: CompletionItem[]) {
    mechanicList.forEach((mechanic: MythicMechanic) => {
        mechanic.name.forEach((name: string) => {
            completionItems.push(mechanicCompletion(mechanic, name));
        });
    });
}

/**
 * The completion of a Mechanic by one of its names. A Shared name says the plugins that share it.
 * A Mechanic with no Attributes, its own and those it inherits alike, puts in its name alone; any
 * other puts in braces and asks for completions in them. Ask it once every registry is loaded:
 * it resolves what the Mechanic inherits.
 */
function mechanicCompletion(mechanic: MythicMechanic, name: string): CompletionItem {
    const shared = mechanic.mechanics();
    const completionItem: CompletionItem = {
        label: name,
        kind: CompletionItemKind.Function,
        detail: `${mechanic.description}`,
        insertTextFormat: InsertTextFormat.Snippet,
    };
    if (shared.length > 1) {
        completionItem.labelDetails = { description: `shared by ${joinedPlugins(shared)}` };
    }
    if (mechanic.getAttributes().length === 0) {
        completionItem.insertText = name;
    } else {
        completionItem.insertText = name + '{$0}';
        completionItem.command = retriggerCompletionsCommand;
    }
    return completionItem;
}
