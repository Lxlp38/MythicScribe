import { ConfigProvider } from '@common/providers/configProvider';
import * as vscode from 'vscode';
import { scribeCodeLensProvider } from '@common/providers/codeLensProvider';

import { nodeStore } from '../nodeStore';
import type { MarkKind } from '../readNodes';

/** Draws the marks of the document store in the editors. It keeps no marks of its own. */
class NodeDecorations {
    private types = new Map<MarkKind, vscode.TextEditorDecorationType>();

    registry: Record<MarkKind, vscode.DecorationRenderOptions> = {
        delayTracking: {
            after: {
                color: 'gray',
                margin: '0 0 0 1em',
            },
        },
        soundPlayback: {
            gutterIconPath: undefined,
            gutterIconSize: 'contain',
        },
        specificSoundPlayback: {
            gutterIconPath: undefined,
            gutterIconSize: 'contain',
        },
        createMetaskillDocumentation: {
            gutterIconPath: undefined,
            gutterIconSize: 'contain',
        },
    };

    public addContext(context: vscode.ExtensionContext) {
        const soundImage = vscode.Uri.joinPath(
            context.extensionUri,
            'assets',
            'utils',
            'minecraftsounds.png'
        );
        this.registry.soundPlayback.gutterIconPath = soundImage;
        this.registry.specificSoundPlayback.gutterIconPath = soundImage;
        context.subscriptions.push({ dispose: () => this.types.forEach((type) => type.dispose()) });
    }

    /** Draws the marks of the editor's document that the settings turn on, and only those. */
    public draw(editor: vscode.TextEditor) {
        const marks = nodeStore.marksOf(editor.document.uri);
        for (const kind of Object.keys(this.registry) as MarkKind[]) {
            const shown = ConfigProvider.registry.decorationOptions.get(kind)
                ? marks.filter((mark) => mark.kind === kind)
                : [];
            if (shown.length === 0 && !this.types.has(kind)) {
                continue;
            }
            editor.setDecorations(
                this.typeOf(kind),
                shown.map(({ range, after }) => ({
                    range,
                    renderOptions: after ? { after: { contentText: after } } : undefined,
                }))
            );
        }
    }

    private typeOf(kind: MarkKind): vscode.TextEditorDecorationType {
        let type = this.types.get(kind);
        if (!type) {
            type = vscode.window.createTextEditorDecorationType(this.registry[kind]);
            this.types.set(kind, type);
        }
        return type;
    }
}

export const nodeDecorations = new NodeDecorations();

/** Draws the marks in every visible editor, and asks for the CodeLenses again. */
export function drawMarks() {
    for (const editor of vscode.window.visibleTextEditors) {
        nodeDecorations.draw(editor);
    }
    scribeCodeLensProvider.refresh();
}
