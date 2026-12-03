import * as vscode from 'vscode';
import { getLineKeys, getSchema } from '@common/datasets/schemaDatasets';
import { commentTagsCompletionProvider } from '@common/completions/component/commentTagsCompletionProvider';

import { keyAliases, registryKey, TriggerType } from '../objectInfos';
import { triggerfileCompletionProvider } from '../completions/file/triggerfileCompletionProvider';
import { mechanicCompletionProvider } from '../completions/component/mechanicsCompletionProvider';
import { ConfigProvider } from '../providers/configProvider';
import {
    attributeCompletionProvider,
    attributeValueCompletionProvider,
} from '../completions/component/attributeCompletionProvider';
import { conditionCompletionProvider } from '../completions/component/conditionsCompletionProvider';
import { inlineConditionCompletionProvider } from '../completions/component/inlineconditionCompletionProvider';
import {
    inlineMetaskillCompletionProvider,
    metaskillCompletionProvider,
} from '../completions/component/inlinemetaskillCompletionProvider';
import { mechaniclineCompletionProvider } from '../completions/component/mechaniclineCompletionProvider';
import { targeterCompletionProvider } from '../completions/component/targeterCompletionProvider';
import { hoverProvider } from '../cursorLocationActions/providers/hoverprovider';
import { removeBracketsTextListener } from '../textchanges/bracketsremover';
import { shortcutsProvider } from '../textchanges/shortcuts';
import { ScribeMechanicHandler } from '../datasets/ScribeMechanic';
import { genericFileCompletionProvider } from '../completions/file/genericFileCompletionProvider';
import { definitionProvider } from '../cursorLocationActions/providers/definitionProvider';
import { placeholderCompletionProvider } from '../completions/component/placeholderCompletion';

type SubscriptionFunction = () => vscode.Disposable;
type SubscriptionCondition = () => boolean;

export abstract class AbstractScribeSubscription {
    private subscriptions: vscode.Disposable[] = [];
    private subscriptionFunctions: SubscriptionFunction[] = [];
    private enableConditions: SubscriptionCondition[] = [];
    private childSubscriptionHandlers: AbstractScribeSubscription[] = [];

    constructor(
        subscriptionFunctions: SubscriptionFunction[],
        conditions: SubscriptionCondition[] = []
    ) {
        this.subscriptionFunctions = subscriptionFunctions;
        this.enableConditions = conditions;
    }

    /**
     * Enables a subscription by adding it to the subscriptions list and the context's subscriptions.
     *
     * @param subscription - The subscription to be enabled and added to the lists.
     */
    enable(subscription: vscode.Disposable, context: vscode.ExtensionContext) {
        this.subscriptions.push(subscription);
        context.subscriptions.push(subscription);
    }

    /**
     * Enables all subscriptions by first disposing of all existing subscriptions,
     * then enabling all child subscription handlers, and finally enabling the
     * subscription functions if all enable conditions are met.
     *
     * @remarks
     * - This method first calls `disposeAll` to clear any existing subscriptions.
     * - It then iterates over `childSubscriptionHandlers` and calls `enableAll` on each handler.
     * - If all `enableConditions` return true, it iterates over `subscriptionFunctions`
     *   and calls `enable` on the result of each function.
     */
    enableAll(context: vscode.ExtensionContext) {
        this.disposeAll();
        this.childSubscriptionHandlers.forEach((handler) => {
            handler.enableAll(context);
        });

        if (this.enableConditions.every((condition) => condition())) {
            this.subscriptionFunctions.forEach((func) => {
                this.enable(func(), context);
            });
        }
    }

    /**
     * Disposes of all child subscription handlers and subscriptions.
     *
     * This method iterates over all child subscription handlers and calls their
     * `disposeAll` method to ensure they are properly disposed of. It then iterates
     * over all subscriptions and calls their `dispose` method to release any resources
     * they may be holding. Finally, it clears the subscriptions array.
     */
    disposeAll() {
        this.childSubscriptionHandlers.forEach((handler) => {
            handler.disposeAll();
        });

        if (this.subscriptions.length === 0) {
            return;
        }
        this.subscriptions.forEach((subscription) => {
            subscription.dispose();
        });

        this.subscriptions.length = 0;
    }

    /**
     * Adds one or more child subscription handlers to the current subscription handler.
     *
     * @param {...AbstractScribeSubscription[]} handler - The subscription handlers to be added.
     */
    addChildSubscriptionHandler(...handler: AbstractScribeSubscription[]) {
        this.childSubscriptionHandlers.push(...handler);
    }
}

/** The keys whose mechanics run on a Trigger, and the Trigger type. */
const triggerKeys: Partial<Record<registryKey, [TriggerType, string][]>> = {
    item: [
        [TriggerType.ITEM, 'Skills'],
        [TriggerType.FURNITURE, 'FurnitureSkills'],
        [TriggerType.BLOCK, 'CustomBlockSkills'],
    ],
    mob: [[TriggerType.MOB, 'Skills']],
    archetype: [[TriggerType.ARCHETYPE, 'Skills']],
    enchantment: [[TriggerType.ENCHANTMENT, 'Skills']],
};

/** The completions and hovers of a file type, from its Schema. */
class SchemaSubscriptionHandler extends AbstractScribeSubscription {
    constructor(type: registryKey, ...others: SubscriptionFunction[]) {
        const schema = getSchema(type);
        const registry = ScribeMechanicHandler.registry;
        const conditions = getLineKeys(type, 'condition');
        const aiGoals = getLineKeys(type, 'aigoal');
        const aiTargets = getLineKeys(type, 'aitarget');
        super([
            () => genericFileCompletionProvider(schema),
            () =>
                hoverProvider(
                    schema,
                    { keys: conditions, registry: registry.condition },
                    { keys: aiGoals, registry: registry.aigoal },
                    { keys: aiTargets, registry: registry.aitarget }
                ),
            () => conditionCompletionProvider(conditions),
            () => mechanicCompletionProvider(registry.aigoal, aiGoals),
            () => mechanicCompletionProvider(registry.aitarget, aiTargets),
            ...(triggerKeys[type] ?? []).map(
                ([triggerType, key]) =>
                    () =>
                        triggerfileCompletionProvider(triggerType, [key])
            ),
            ...others,
        ]);
    }
}

class GlobalSubscriptionHandler extends AbstractScribeSubscription {
    constructor() {
        super(
            [
                () => attributeCompletionProvider(),
                () => attributeValueCompletionProvider(),
                () => inlineConditionCompletionProvider(),
                () => inlineMetaskillCompletionProvider(),
                () => mechaniclineCompletionProvider(),
                () =>
                    mechanicCompletionProvider(
                        ScribeMechanicHandler.registry.mechanic,
                        keyAliases.Skills
                    ),
                () => targeterCompletionProvider(),
                () => definitionProvider(),
                () => metaskillCompletionProvider(),
                () => placeholderCompletionProvider(),
            ],
            []
        );

        this.addChildSubscriptionHandler(
            new ShortcutsSubscriptionHandler(),
            new TextChangesSubscriptionHandler()
        );
    }
}

class TextChangesSubscriptionHandler extends AbstractScribeSubscription {
    constructor() {
        super(
            [() => removeBracketsTextListener()],
            [
                () =>
                    ConfigProvider.registry.generic.get(
                        'enableEmptyBracketsAutomaticRemoval'
                    ) as boolean,
            ]
        );
    }
}

class ShortcutsSubscriptionHandler extends AbstractScribeSubscription {
    constructor() {
        super(
            [() => shortcutsProvider()],
            [() => ConfigProvider.registry.generic.get('enableShortcuts') as boolean]
        );
    }
}

class PinSubscriptionHandler extends AbstractScribeSubscription {
    constructor() {
        super([], []);
    }
}

interface ScribeSubscriptionHandler {
    registry: Record<registryKey | 'global', AbstractScribeSubscription>;
    disposeAll(): void;
}

export const ScribeSubscriptionHandler: ScribeSubscriptionHandler = {
    registry: {
        global: new GlobalSubscriptionHandler(),
        mob: new SchemaSubscriptionHandler('mob'),
        metaskill: new SchemaSubscriptionHandler('metaskill', () =>
            commentTagsCompletionProvider()
        ),
        item: new SchemaSubscriptionHandler('item'),
        droptable: new SchemaSubscriptionHandler('droptable'),
        stat: new SchemaSubscriptionHandler('stat'),
        pin: new PinSubscriptionHandler(),
        placeholder: new SchemaSubscriptionHandler('placeholder'),
        randomspawn: new SchemaSubscriptionHandler('randomspawn'),
        equipmentset: new SchemaSubscriptionHandler('equipmentset'),
        archetype: new SchemaSubscriptionHandler('archetype'),
        talenttree: new SchemaSubscriptionHandler('talenttree'),
        reagent: new SchemaSubscriptionHandler('reagent'),
        experiencecurve: new SchemaSubscriptionHandler('experiencecurve'),
        experiencesource: new SchemaSubscriptionHandler('experiencesource'),
        point: new SchemaSubscriptionHandler('point'),
        menu: new SchemaSubscriptionHandler('menu'),
        achievement: new SchemaSubscriptionHandler('achievement'),
        enchantment: new SchemaSubscriptionHandler('enchantment'),
    },

    disposeAll(): void {
        Object.values(this.registry).forEach((handler) => {
            handler.disposeAll();
        });
    },
};
