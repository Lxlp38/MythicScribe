import * as vscode from 'vscode';
import { retriggerCompletionsCommand } from '@common/constants';
import { fromVsUri } from '@common/utils/vscodeValues';

import {
    SchemaElement,
    SchemaElementSpecialKeys,
    WildKeySchemaElement,
    Schema,
} from '../../../core/objectInfos';
import { findElement, findOptions } from '../../../core/schemas/schemaElement';
import { isEmptyLine, getIndentation, getDefaultIndentation } from '../../utils/yamlutils';
import { getHandlerForElement } from './schemaElementResolutionMapping';
import { handleArrayKeySchemaKey } from './helpers';

// --- Main Entry Point ---
export async function generateFileCompletion(
    document: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.CompletionContext,
    schema: Schema
): Promise<vscode.CompletionItem[] | undefined> {
    // 1. Structure Completion (New Lines)
    if (isEmptyLine(document, position.line)) {
        return resolveStructureCompletion(document, position, schema);
    }

    // 2. Value Completion (Invocation)
    if (context.triggerKind === vscode.CompletionTriggerKind.Invoke) {
        return resolveValueCompletion(document, position, context, schema);
    }

    return undefined;
}

// --- Logic Implementations ---

/**
 * The completion items of a new line: a snippet for a new list element (dash), a new key
 * of a map, or the options that can go there.
 */
function resolveStructureCompletion(
    document: vscode.TextDocument,
    position: vscode.Position,
    schema: Schema
): vscode.CompletionItem[] | undefined {
    const column = getIndentation(document.lineAt(position.line).text);
    const found = findOptions(document.getText(), position.line, column, schema, {
        indent: getDefaultIndentation(),
        uri: fromVsUri(document.uri),
    });
    if (!found) {
        return undefined;
    }
    const indentation = ' '.repeat(Math.max(0, found.column - column));

    switch (found.kind) {
        case 'list': {
            const item = new vscode.CompletionItem('-', vscode.CompletionItemKind.Snippet);
            item.insertText = new vscode.SnippetString(indentation + '- $0');
            item.command = retriggerCompletionsCommand;
            return [item];
        }
        case 'map': {
            const item = new vscode.CompletionItem('New Key', vscode.CompletionItemKind.Snippet);
            item.insertText = new vscode.SnippetString(indentation + '$1: $2');
            item.command = retriggerCompletionsCommand;
            return [item];
        }
        case 'options':
            return generateSchemaKeysCompletion(found.options, indentation);
    }
}

/**
 * Genera i completion item per le chiavi di uno Schema.
 * Gestisce WildKey e ArrayKey espandendoli, poi delega la creazione dello snippet all'Handler del tipo.
 */
function generateSchemaKeysCompletion(
    schema: Schema,
    indentation: string
): vscode.CompletionItem[] {
    const completionItems: vscode.CompletionItem[] = [];

    Object.entries(schema).forEach(([key, element]) => {
        // WildKey handling
        if (key === SchemaElementSpecialKeys.WILDKEY) {
            const wildKeyElement = element as WildKeySchemaElement;
            const completionItem = new vscode.CompletionItem(
                wildKeyElement.display,
                vscode.CompletionItemKind.File
            );
            completionItem.insertText = new vscode.SnippetString(indentation + '$1' + ':');
            completionItems.push(completionItem);
            return;
        }

        // ArrayKey expansion vs Standard Key
        let iterableMapping: Array<{ key: string; element: SchemaElement }>;

        if (key === SchemaElementSpecialKeys.ARRAYKEY) {
            iterableMapping = handleArrayKeySchemaKey(element);
        } else {
            iterableMapping = [{ key, element }];
        }

        // Generation of Items delegated to Handlers
        for (const { key: mappedKey, element: mappedElement } of iterableMapping) {
            const handler = getHandlerForElement(mappedElement.type);
            const items = handler.provideStructureCompletion(mappedKey, mappedElement, indentation);
            if (mappedElement.default !== undefined) {
                // Markdown already, as in the hover.
                const documentation = new vscode.MarkdownString(`Default ${mappedElement.default}`);
                items.forEach((item) => (item.documentation = documentation));
            }
            completionItems.push(...items);
        }
    });

    return completionItems;
}

/**
 * Resolves suggestions for values (after invocation on key or list).
 */
async function resolveValueCompletion(
    document: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.CompletionContext,
    schema: Schema
): Promise<vscode.CompletionItem[] | undefined> {
    const found = findElement(document.getText(), position.line, schema, {
        uri: fromVsUri(document.uri),
    });
    if (!found?.element || !found.offered) {
        return undefined;
    }
    const { element, key, valueStart } = found;
    const handler = getHandlerForElement(element.type);

    return handler.provideValueCompletion(element, {
        document,
        position,
        context,
        // After a key, the spaces before the value are not part of it.
        textExtractor: key
            ? (text) => text.substring(valueStart).trim()
            : (text) => text.substring(valueStart),
    });
}
