import * as vscode from 'vscode';
import { getFileType } from '@core/fileType';
import { linesOfKeys } from '@core/mechanicLine';
import { mythicLanguages } from '@common/providers/mythicLanguages';
import { fromVsUri } from '@common/utils/vscodeValues';

import { SchemaElement } from '../../../core/objectInfos';
import { MythicAttribute, MythicMechanic } from '../../../core/datasets/ScribeMechanic';
import { CursorLocationAction } from '../cursorLocationAction';
import { MythicNode } from '../../../core/mythicnodes/MythicNode';

/** The hovers of a document whose file type has a Schema. */
export function hoverProvider() {
    return mythicLanguages.registerHoverProvider({
        provideHover(
            document: vscode.TextDocument,
            position: vscode.Position
        ): vscode.ProviderResult<vscode.Hover> {
            const type = getFileType(fromVsUri(document.uri));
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
                linesOfKeys(type)
            );
            if (locationAction) {
                return locationAction;
            }
            return CursorLocationAction.forNode(document, position, getHoverForNode);
        },
    });
}

function getHoverForNode([node]: MythicNode[]): vscode.ProviderResult<vscode.Hover> {
    return new vscode.Hover(
        (node.description.text !== '' ? node.description.text + '\n---\n' : ``) +
            `Type: ${node.type.replace(/s$/, '')}\n\n`
    );
}

/** The hover of a Mechanic: of each Mechanic of a Shared name, one after the other. */
async function getHover(mechanic: MythicMechanic): Promise<vscode.Hover> {
    const hoverContent = new vscode.MarkdownString(
        mechanic.mechanics().map(getHoverText).join('\n\n---\n\n')
    );

    // Enable support for links
    hoverContent.isTrusted = true;
    hoverContent.supportHtml = true;

    // Return the hover with the formatted content
    return new vscode.Hover(hoverContent);
}

function getHoverText(mechanic: MythicMechanic): string {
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
    return hoverContent.value;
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

/**
 * The hover of a Schema option, or of an Alias: the hover of its option, with the option's
 * name. Its default is Markdown already, so it is not put in code.
 */
export function getHoverForFileElement(title: string, schemaElement: SchemaElement): vscode.Hover {
    const defaultLine =
        schemaElement.default !== undefined ? `\n#### Default ${schemaElement.default}\n` : '';
    const hoverContent = new vscode.MarkdownString(`
## [${title}](${schemaElement.link})
${aliasLine(schemaElement)}${defaultLine}
${schemaElement.description ? schemaElement.description : 'No description provided.'}

---

##### Plugin: ${schemaElement.plugin || 'Base'}

---
`);
    hoverContent.isTrusted = true;
    return new vscode.Hover(hoverContent);
}

/** Which option an Alias is of, or the Aliases of an option. */
function aliasLine({ aliasOf, aliases }: SchemaElement): string {
    if (aliasOf) {
        return `\n#### Alias of \`${aliasOf}\`\n`;
    }
    if (aliases?.length) {
        return `\n#### Aliases ${aliases.map((alias) => `\`${alias}\``).join(', ')}\n`;
    }
    return '';
}
