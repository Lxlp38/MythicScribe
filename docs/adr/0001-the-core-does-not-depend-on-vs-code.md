# The core does not depend on VS Code

The code that reads config files and the Datasets (text places, file types, Mechanic lines, Links, Schema elements, Nodes and their store, and loading the Datasets) lives in `src/core/`, and nothing there imports `vscode` or the extension's providers. A lint rule on the folder enforces it. Its value types are the Language Server Protocol's (`Range`, `Position`, `CompletionItem` and the rest, from `vscode-languageserver-types`), and documents are named by URI strings. The extension gives the core what it needs from VS Code (logging, settings, file access and storage) and turns the core's results into `vscode` objects. We did this so that a command-line checker, an MCP server or a language server can be built on the same code later, and so that the core's tests run in plain Node. None of those front ends exists yet.

## Considered Options

- **Leave the code as it was**, with `vscode` imported everywhere. Simpler now, but every future front end would need a rewrite first, and no test could run outside VS Code.
- **The core's own value types**, or VS Code's look-alikes. We took the LSP types because a language server needs them as they are, they have no dependencies, and they count characters the same way as JavaScript strings (UTF-16).
- **A `packages/core` workspace package now.** Nothing would consume it as a package yet, so it waits for the first front end. Moving `src/core/` there is a `git mv`.
