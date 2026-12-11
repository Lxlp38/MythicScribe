import * as vscode from 'vscode';

export type DecorationMap = {
    decorationType: vscode.TextEditorDecorationType;
    options: vscode.DecorationOptions[];
};

type Uri = ReturnType<typeof vscode.Uri.toString>;

export abstract class DecorationProvider<T, D extends string = string> extends vscode.Disposable {
    protected typeRegistry = new Map<D, vscode.TextEditorDecorationType>();

    // Present status of the decorations for each document
    protected decorationCache = new Map<Uri, Map<string, DecorationMap>>();

    // What each editor shows: two editors can show one document
    private drawnTypes = new WeakMap<vscode.TextEditor, Set<vscode.TextEditorDecorationType>>();

    private disposables: vscode.Disposable[] = [];

    constructor() {
        super(() => {
            this.onDispose();
        });
        this.disposables.push(
            vscode.window.onDidChangeVisibleTextEditors(this.redraw.bind(this)),
            vscode.workspace.onDidCloseTextDocument((document) => {
                this.resetCacheForDocument(document.uri);
            })
        );
    }

    /** Draws what is known of each document: an editor just shown has none of it. */
    private redraw() {
        for (const editor of vscode.window.visibleTextEditors) {
            const decorations = this.decorationCache.get(editor.document.uri.toString());
            if (decorations) {
                this.updateDecorations(decorations, editor);
            }
        }
    }

    protected abstract getDecorationTypeKey(input: T): D;

    protected abstract createDecorationType(input: T): vscode.TextEditorDecorationType;

    protected getDecoration(input: T): [vscode.TextEditorDecorationType, string] {
        const key = this.getDecorationTypeKey(input);
        if (this.typeRegistry.has(key)) {
            return [this.typeRegistry.get(key)!, key];
        }
        const decoration = this.createDecorationType(input);
        this.typeRegistry.set(key, decoration);
        return [decoration, key];
    }

    protected getRange(i: number, match: RegExpExecArray): vscode.Range {
        const startPos = new vscode.Position(i, match.index);
        const endPos = new vscode.Position(i, match.index + match[0].length);
        return new vscode.Range(startPos, endPos);
    }

    public addDecoration(
        decorations: Map<string, DecorationMap>,
        index: { line: number; match: RegExpExecArray } | vscode.Range,
        input: T,
        options?: Partial<vscode.DecorationOptions>
    ): vscode.Range {
        const range =
            index instanceof vscode.Range ? index : this.getRange(index.line, index.match);
        const [decorationType, key] = this.getDecoration(input);
        if (!decorations.has(key)) {
            decorations.set(key, {
                decorationType,
                options: [],
            });
        }
        decorations.get(key)!.options.push({ ...options, range: range });
        return range;
    }

    protected clearDecorations() {
        this.typeRegistry.forEach((value) => {
            value.dispose();
        });
        this.typeRegistry.clear();
        // Disposing a type took it off every editor.
        this.drawnTypes = new WeakMap();
        this.decorationCache.forEach((map) => {
            map.forEach((value) => {
                value.decorationType.dispose();
            });
        });
        this.decorationCache.clear();
    }

    /** Draws the decorations in every editor that shows the document, now or later. */
    protected setDecorations(
        document: vscode.TextDocument,
        decorations: Map<string, DecorationMap>
    ) {
        const uri = document.uri.toString();
        this.decorationCache.set(uri, decorations);
        for (const editor of vscode.window.visibleTextEditors) {
            if (editor.document.uri.toString() === uri) {
                this.updateDecorations(decorations, editor);
            }
        }
    }

    /** Draws the decorations in the editor, in place of those it shows. */
    private updateDecorations(decorations: Map<string, DecorationMap>, editor: vscode.TextEditor) {
        const types = new Set([...decorations.values()].map((value) => value.decorationType));
        this.drawnTypes.get(editor)?.forEach((type) => {
            if (!types.has(type)) {
                editor.setDecorations(type, []);
            }
        });
        decorations.forEach((value) => {
            editor.setDecorations(value.decorationType, value.options);
        });
        this.drawnTypes.set(editor, types);
    }

    protected onDispose() {
        this.clearDecorations();
        this.disposables.forEach((d) => d.dispose());
    }

    public resetCacheForDocument(uri: vscode.Uri) {
        const uriString = uri.toString();
        if (this.decorationCache.has(uriString)) {
            this.decorationCache.get(uriString)!.clear();
            this.decorationCache.delete(uriString);
        }
    }
}
