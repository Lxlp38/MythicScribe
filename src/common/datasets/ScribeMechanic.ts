import {
    type CompletionItem,
    CompletionItemKind,
    InsertTextFormat,
} from 'vscode-languageserver-types';
import { getScribeEnumHandler, AbstractScribeEnum } from '@common/datasets/ScribeEnum';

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
    /** The completion of each name, by the name in lower case. */
    completionsCache: Map<string, CompletionItem> = new Map();

    clear() {
        this.values = [];
        this.nameMap.clear();
        this.classMap.clear();
        this.completionsCache.clear();
    }

    add(mechanic: MythicMechanic, defaultExtend?: string) {
        this.values.push(mechanic);
        mechanic.name.forEach((name) => {
            this.nameMap.set(name.toLowerCase(), mechanic);
        });
        this.classMap.set(mechanic.class.toLowerCase(), mechanic);
        mechanic.name.forEach((name) => {
            this.completionsCache.set(
                name.toLowerCase(),
                mechanicCompletion(mechanic, name, defaultExtend)
            );
        });
    }

    getByName(name: string): MythicMechanic | undefined {
        return this.nameMap.get(name.toLowerCase());
    }

    getByClass(name: string): MythicMechanic | undefined {
        return this.classMap.get(name.toLowerCase());
    }
}

class MechanicMultiContainer {
    private containers: Map<string, MechanicContainer> = new Map();
    private nameResolutionMap: Map<string, MechanicContainer> = new Map();
    private classResolutionMap: Map<string, MechanicContainer> = new Map();

    getContainer(id: string): MechanicContainer {
        if (!this.containers.has(id)) {
            this.containers.set(id, new MechanicContainer());
        }
        return this.containers.get(id)!;
    }

    getContainers(): MechanicContainer[] {
        return Array.from(this.containers.values());
    }

    clear() {
        this.containers.clear();
        this.nameResolutionMap.clear();
        this.classResolutionMap.clear();
    }

    clearContainer(id: string) {
        if (this.containers.has(id)) {
            this.containers.get(id)!.clear();
        }
    }

    addToContainer(id: string, mechanic: MythicMechanic) {
        const container = this.getContainer(id);
        container.add(mechanic);
    }

    getByNameFromAllContainers(name: string): MythicMechanic | undefined {
        const lowerName = name.toLowerCase();
        if (this.nameResolutionMap.has(lowerName)) {
            const maybeValue = this.nameResolutionMap.get(lowerName)!.getByName(lowerName);
            if (maybeValue) {
                return maybeValue;
            }
            this.nameResolutionMap.delete(lowerName);
        }
        for (const container of this.containers.values()) {
            const ret = container.getByName(lowerName);
            if (ret) {
                this.nameResolutionMap.set(lowerName, container);
                return ret;
            }
        }
        return undefined;
    }

    getByClassFromAllContainers(name: string): MythicMechanic | undefined {
        const lowerName = name.toLowerCase();
        if (this.classResolutionMap.has(lowerName)) {
            const maybeValue = this.classResolutionMap.get(lowerName)!.getByClass(lowerName);
            if (maybeValue) {
                return maybeValue;
            }
            this.classResolutionMap.delete(lowerName);
        }
        for (const container of this.containers.values()) {
            const ret = container.getByClass(lowerName);
            if (ret) {
                this.classResolutionMap.set(lowerName, container);
                return ret;
            }
        }
        return undefined;
    }

    getCompletionsFromAllContainers(): CompletionItem[] {
        const completions: CompletionItem[] = [];
        for (const container of this.containers.values()) {
            completions.push(...container.completionsCache.values());
        }
        return completions;
    }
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
    readonly defaultExtend: string | undefined = undefined;

    private mechanics: MechanicContainer = new MechanicContainer();
    /** The Mechanics of Custom datasets: a name of theirs is shared with none. */
    private customMechanics: Set<MythicMechanic> = new Set();
    private lambdaMechanics: MechanicMultiContainer = new MechanicMultiContainer();
    /** The mechanics that an Enum gives names to. */
    private enumNamed: Mechanic[] = [];
    /** What they are by each of those names, in lower case. */
    private byEnumName: Map<string, MythicMechanic> = new Map();

    get mechanicCompletions() {
        const completions = [...this.mechanics.completionsCache.values()];
        addMechanicCompletions(this.getMechanicsNamedByEnums(), completions, this.defaultExtend);
        completions.push(...this.lambdaMechanics.getCompletionsFromAllContainers());
        // console.log(
        //     'Lambda Completions are',
        //     this.lambdaMechanics.getCompletionsFromAllContainers()
        // );
        return completions;
    }

    get mechanicClasses(): string[] {
        return Array.from(this.mechanics.classMap.keys());
    }

    /**
     * Adds the Mechanics of a built-in Dataset, those of disabled Plugins left out. A name that a
     * built-in Mechanic of another plugin has becomes a Shared name; any other name or class that
     * the registry has already is theirs from now on. It throws, and adds none, when one of them
     * cannot be read.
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
        const added = mechanic
            .filter((m) => getSettings().isPluginEnabled(m.plugin))
            .map((m) => ({
                mythicMechanic: new MythicMechanic(m, this),
                // Read here, so that a Mechanic without names throws before any is added.
                names: m.name.map((name) => ({ name, lowerName: name.toLowerCase() })),
                className: m.class.toLowerCase(),
                m,
            }));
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
        this.mechanics.completionsCache.set(
            lowerName,
            mechanicCompletion(mechanic, name, this.defaultExtend)
        );
    }

    getMechanics(): MythicMechanic[] {
        const allMechanics = [...this.mechanics.values];
        for (const container of this.lambdaMechanics.getContainers()) {
            allMechanics.push(...container.values);
        }
        return allMechanics;
    }

    getMechanicByName(name: string): MythicMechanic | undefined {
        const lowerName = name.toLowerCase();
        if (this.mechanics.nameMap.has(lowerName)) {
            return this.mechanics.nameMap.get(lowerName);
        }
        const maybeMechanic = this.lambdaMechanics.getByNameFromAllContainers(lowerName);
        if (maybeMechanic) {
            return maybeMechanic;
        }
        return this.getMechanicByEnumName(lowerName);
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

    getMechanicByClass(name: string): MythicMechanic | undefined {
        const lowerName = name.toLowerCase();
        if (this.mechanics.classMap.has(lowerName)) {
            return this.mechanics.classMap.get(lowerName);
        }
        const maybeMechanic = this.lambdaMechanics.getByClassFromAllContainers(lowerName);
        if (maybeMechanic) {
            return maybeMechanic;
        }
        return undefined;
    }

    emptyDatasets() {
        this.mechanics.clear();
        this.customMechanics.clear();
        this.enumNamed = [];
        this.byEnumName.clear();
        for (const container of this.lambdaMechanics.getContainers()) {
            container.clear();
        }
    }

    addLambdaMechanic(id: string, mechanic: MythicMechanic) {
        this.lambdaMechanics.addToContainer(id, mechanic);
        return;
    }

    clearLambdaContainer(id: string) {
        this.lambdaMechanics.clearContainer(id);
    }

    clearAllLambdaContainers() {
        for (const container of this.lambdaMechanics.getContainers()) {
            container.clear();
        }
    }
}
class ScribeMechanicRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.MECHANIC;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.mechanic;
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
    override readonly defaultExtend: string = 'WrappedPathfindingGoal';
}
class ScribeAIGoalRegistry extends AbstractScribeMechanicRegistry {
    override readonly type: ObjectType = ObjectType.AIGOAL;
    override readonly folder: string | undefined = MECHANIC_FOLDERS.aigoal;
    override readonly defaultExtend: string = 'WrappedPathfindingGoal';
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

export function addMechanicCompletions(
    mechanicList: MythicMechanic[],
    completionItems: CompletionItem[],
    defaultExtend?: string
) {
    mechanicList.forEach((mechanic: MythicMechanic) => {
        mechanic.name.forEach((name: string) => {
            completionItems.push(mechanicCompletion(mechanic, name, defaultExtend));
        });
    });
}

/** The completion of a Mechanic by one of its names. A Shared name says the plugins that share it. */
function mechanicCompletion(
    mechanic: MythicMechanic,
    name: string,
    defaultExtend: string | undefined
): CompletionItem {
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
    if (
        mechanic.getMyAttributes().length === 0 &&
        mechanic.extends &&
        defaultExtend &&
        mechanic.extends === defaultExtend
    ) {
        completionItem.insertText = name;
    } else {
        completionItem.insertText = name + '{$0}';
        completionItem.command = retriggerCompletionsCommand;
    }
    return completionItem;
}
