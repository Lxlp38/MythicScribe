import * as vscode from 'vscode';
import { FileTypeInfo, getFileType } from '@common/fileType';
import { mythicLanguages } from '@common/providers/mythicLanguages';

import { SchemaElement } from '../../objectInfos';
import {
    MythicAttribute,
    MythicMechanic,
    ScribeMechanicHandler,
} from '../../datasets/ScribeMechanic';
import { CursorLocationAction } from '../cursorLocationAction';
import { MythicNode } from '../../mythicnodes/MythicNode';
import { KeyDependentMechanicLikeHover } from './types/KeyDependantMechanicLikeHover';

/** The hovers of a document whose file type has a Schema. */
export function hoverProvider() {
    return mythicLanguages.registerHoverProvider({
        provideHover(
            document: vscode.TextDocument,
            position: vscode.Position
        ): vscode.ProviderResult<vscode.Hover> {
            const type = getFileType(document.uri);
            if (!type?.schema) {
                return undefined;
            }
            const locationAction = CursorLocationAction.forSchema(
                document,
                position,
                type.schema,
                {
                    fileElementFunction: getHoverForFileElement,
                    attributeFunction: getHoverForAttribute,
                    mechanicFunction: getHover,
                },
                ...keyDependencies(type)
            );
            if (locationAction) {
                return locationAction;
            }
            const nodeAction = CursorLocationAction.forNode(document, position, {
                node: getHoverForNode,
                mechanic: getHover,
            });
            if (nodeAction) {
                return nodeAction;
            }
            return undefined;
        },
    });
}

/** The keys of a file type whose lines are of an Object type other than mechanics. */
function keyDependencies(type: FileTypeInfo): KeyDependentMechanicLikeHover[] {
    const registry = ScribeMechanicHandler.registry;
    return (['condition', 'aigoal', 'aitarget', 'consumeeffect'] as const).map((lines) => ({
        keys: type.lineKeys(lines),
        registry: registry[lines],
    }));
}

function getHoverForNode(node: MythicNode): vscode.ProviderResult<vscode.Hover> {
    return new vscode.Hover(
        (node.description.text !== '' ? node.description.text + '\n---\n' : ``) +
            `Type: ${node.registry.type.replace(/s$/, '')}\n\n`
    );
}

async function getHover(mechanic: MythicMechanic): Promise<vscode.Hover> {
    // Combine the mechanic names into a comma-separated string for the mechanic's names
    const mechanicNames = mechanic.name.join(', ');

    // Start building the hover content for the mechanic
    const hoverContent = new vscode.MarkdownString(`
### [${mechanic.registry.type}](${mechanic.link})
[\`${mechanicNames}\`](${mechanic.link})


### Description
${mechanic.description}

---

`);
    const mechanicAttributes = mechanic.getMyAttributes();
    // Check if there are any attributes to display in the table
    if (mechanicAttributes && mechanicAttributes.length > 0) {
        // Add headers for the attribute table
        hoverContent.appendMarkdown(`\n\n`);
        hoverContent.appendMarkdown(`
| **Name**        | **Aliases**    | **Description**                  | **Default**       | **Type**            |
|-----------------|----------------|----------------------------------|-------------------|---------------------|
`);

        // Add each attribute to the table
        mechanicAttributes.forEach((attribute: MythicAttribute) => {
            const attributeName = attribute.name[0]; // First element as the primary name
            const attributeAliases = attribute.name.slice(1).join(', ') || ''; // Remaining names as aliases
            const attributeDescription = attribute.description || 'No description provided.';
            const defaultValue = attribute.default_value || 'None'; // Assuming there's a defaultValue field
            const attributeType = attribute.displayType || '';

            // Append the attribute details as a row in the table
            hoverContent.appendMarkdown(
                `| ${attributeName ? `\`${attributeName}\`` : ''} | ${attributeAliases ? `\`${attributeAliases}\`` : ''} | ${attributeDescription ? attributeDescription : ''} | ${defaultValue ? `\`${defaultValue}\`` : ''} | ${attributeType ? `\`${attributeType}\`` : ''} |\n`
            );
        });
    }

    hoverContent.appendMarkdown(`\n\n##### Plugin: ${mechanic.plugin}\n\n`);

    if (mechanic.author) {
        hoverContent.appendMarkdown(`\n\n##### Author: ${mechanic.author}\n\n`);
    }
    hoverContent.appendMarkdown(`---`);

    hoverContent.appendMarkdown(
        `\n\n[Get More Information By Visiting Its Wiki Page](${mechanic.link})`
    );

    // Enable support for links
    hoverContent.isTrusted = true;
    hoverContent.supportHtml = true;

    // Return the hover with the formatted content
    return new vscode.Hover(hoverContent);
}

/**
 * Function to return a Markdown hover for the given attribute
 * @param attribute - The attribute object containing name, type, description, and link
 * @returns A new Hover object with Markdown content
 */
async function getHoverForAttribute(attribute: MythicAttribute): Promise<vscode.Hover> {
    // Combine the names into a comma-separated string
    const attributeNames = attribute.name.join(', ');

    // Format the hover content using Markdown
    const hoverContent = new vscode.MarkdownString(`
## [Attribute](${attribute.link})
### [\`${attributeNames}\`](${attribute.link})

#### Type \`${attribute.displayType ?? 'Unknown'}\`
#### Default \`${attribute.default_value}\`
### Description\n\n${attribute.description}
`);

    // Enable support for links
    hoverContent.isTrusted = true;

    // Return a new hover with the formatted content
    return new vscode.Hover(hoverContent);
}

function getHoverForFileElement(title: string, schemaElement: SchemaElement): vscode.Hover {
    const hoverContent = new vscode.MarkdownString(`
## [${title}](${schemaElement.link})

${schemaElement.description ? schemaElement.description : 'No description provided.'}

---

##### Plugin: ${schemaElement.plugin || 'Base'}

---
`);
    hoverContent.isTrusted = true;
    return new vscode.Hover(hoverContent);
}
