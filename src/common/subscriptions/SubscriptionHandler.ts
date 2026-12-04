import * as vscode from 'vscode';
import { getLineKeys, getTriggerTypes } from '@common/datasets/schemaDatasets';
import { fileTypes } from '@common/fileTypes';
import { commentTagsCompletionProvider } from '@common/completions/component/commentTagsCompletionProvider';

import { FileTypeInfoMap } from '../FileTypeInfoMap';
import { keyAliases, Schema } from '../objectInfos';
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

/** The completions and hovers of a file type, from its Schema. */
class SchemaSubscriptionHandler extends AbstractScribeSubscription {
    constructor(type: string, schema: Schema, ...others: SubscriptionFunction[]) {
        const name = fileTypes[type].schema ?? type;
        const registry = ScribeMechanicHandler.registry;
        const conditions = getLineKeys(name, 'condition');
        const aiGoals = getLineKeys(name, 'aigoal');
        const aiTargets = getLineKeys(name, 'aitarget');
        const consumeEffects = getLineKeys(name, 'consumeeffect');
        super([
            () => genericFileCompletionProvider(schema),
            () =>
                hoverProvider(
                    schema,
                    { keys: conditions, registry: registry.condition },
                    { keys: aiGoals, registry: registry.aigoal },
                    { keys: aiTargets, registry: registry.aitarget },
                    { keys: consumeEffects, registry: registry.consumeeffect }
                ),
            () => conditionCompletionProvider(conditions),
            () => mechanicCompletionProvider(registry.aigoal, aiGoals),
            () => mechanicCompletionProvider(registry.aitarget, aiTargets),
            () => mechanicCompletionProvider(registry.consumeeffect, consumeEffects),
            () => triggerfileCompletionProvider(getTriggerTypes(name)),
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

function createFileTypeSubscription(type: string): AbstractScribeSubscription {
    const schema = FileTypeInfoMap[type].schema;
    if (!schema) {
        return new EmptySubscriptionHandler();
    }
    const others = type === 'metaskill' ? [() => commentTagsCompletionProvider()] : [];
    return new SchemaSubscriptionHandler(type, schema, ...others);
}

/** Of a file type that has no Schema. */
class EmptySubscriptionHandler extends AbstractScribeSubscription {
    constructor() {
        super([], []);
    }
}

interface ScribeSubscriptionHandler {
    /** `global`, and one for each file type. */
    registry: Record<string, AbstractScribeSubscription>;
    disposeAll(): void;
}

export const ScribeSubscriptionHandler: ScribeSubscriptionHandler = {
    registry: {
        global: new GlobalSubscriptionHandler(),
        ...Object.fromEntries(
            Object.keys(fileTypes).map((type) => [type, createFileTypeSubscription(type)])
        ),
    },

    disposeAll(): void {
        Object.values(this.registry).forEach((handler) => {
            handler.disposeAll();
        });
    },
};
