# Where each question is answered

Each question about a config file has one home module. Ask it there, and add a new rule for the question there, rather than writing the rule again where you need it. Every module reads plain text, so tests need no VS Code document. The words are in [GLOSSARY.md](../GLOSSARY.md).

Paths start at `src/core/`, where the core is. Those of the extension are written in full, from `src/common/`.

| Question                                                                                      | Home                                   |
| --------------------------------------------------------------------------------------------- | -------------------------------------- |
| Where do rows start and end, which text is a comment, where does a Node start?                | `textPlaces.ts`                        |
| Which Schema rule applies here, and what can go on a new line?                                | `schemas/schemaElement.ts`             |
| What kind of file is this, with which Schema?                                                 | `fileType.ts`                          |
| Which keys hold mechanic lines?                                                               | `keysOfLines` in `mechanicLine.ts`     |
| Which object and attribute is the cursor on? (from a text and an offset)                      | `mechanicLine.ts`                      |
| What does this name point to? Is a name a Built-in name? Which Enum names which kind of Node? | `links.ts`                             |
| What is in this file: its Nodes, Links, findings and marks?                                   | `mythicnodes/readNodes.ts`             |
| What is known of every document, and when is it replaced or forgotten?                        | `mythicnodes/nodeStore.ts`             |
| Which marks does an edit make wrong?                                                          | `edited` in `mythicnodes/nodeStore.ts` |
| Which text of which file does the store hold, and when is it read again?                      | `mythicnodes/workspaceSync.ts`         |
| Which Nodes does a graph show, and how is each reached?                                       | `mythicnodes/nodeGraph.ts`             |

ESLint rejects a regex that finds a comment (`#`) or a row break anywhere in `src/` but `textPlaces.ts`: such a lint error means "ask `textPlaces.ts`, or move the rule there".

The core does not import `vscode`, the extension's modules or Node's built-ins ([ADR 0001](adr/0001-the-core-does-not-depend-on-vs-code.md)). Its files are in `src/core/`, where ESLint rejects such an import, and any import of the rest of `src/`. The core logs through `log.ts`, to the logger that `activate` gives it, and reads the settings through `settings.ts`, which `activate` fills in from `src/common/providers/configProvider.ts`.

The core's places are LSP `Range`s and `Position`s from `vscode-languageserver-types`, and it names documents by URI strings (`vscode-uri` where it needs a path). `mechanicLine.ts` reads a text and an offset, not a VS Code document: `keysOfLinesIn` and `readMechanicLineAt`, which take one, are in `src/common/schemas/resolution/helpers.ts`. The extension turns the core's ranges and URIs into `vscode` ones, and a document's URI and the ranges of an edit into the core's, with `src/common/utils/vscodeValues.ts`, whose `fileTypeOf` gives the file type of a document.

The core's completions are LSP `CompletionItem`s. The Mechanics' are made when the Datasets load, in `datasets/ScribeMechanic.ts`; those of the Mechanics that Enums name, and the placeholders' (`datasets/ScribePlaceholder.ts`), at each request. The completion providers hand them to VS Code through `toVsCompletionItem` in `src/common/utils/vscodeValues.ts`, which converts each item once and sets no trust flag on its Markdown. The command that asks for completions again is in `completionCommands.ts`; `src/common/constants.ts` passes it on to the extension's own completions. The colour Enums write their colour through the callback that `activate` gives to `setColorInserter` in `datasets/ScribeEnum.ts`.

The `NodeStore` class of `mythicnodes/nodeStore.ts` is in the core: it sends the Findings of each document to the `FindingsReport` it is given. It keys its documents by `keyOf`, which folds the case of a `file:` path when it is made with `pathsIgnoreCase`, as the extension's is on Windows and macOS, and keeps the URI it was given, under which the Findings go. The one store of the extension, `nodeStore`, is in `src/common/providers/nodeStoreProvider.ts`. Its Findings go to the Problems panel as warnings, through `reportFindingsTo` in `src/common/providers/diagnosticProvider.ts`, and it gives itself to `setNodesInFiles` in `datasets/ScriptedEnums.ts`, whose Enums list the Nodes found in files. `activate` gives it to `getMobVariables`, which takes the store as an argument.

Two names are close:

- `fileType.ts` decides the file type of a document. The list of file types comes with the Datasets, which put it there (`setFileTypes`).
- `fileTypes.ts` says what a file type is and makes its regex. The build scripts read it too, so it uses nothing of VS Code.

`datasets/datasetLoader.ts` makes the whole set of Datasets, in order, and puts it in use at once, or puts the set in use before back when an error stops it: change there what is loaded, and in which order. It reads the Custom datasets of the settings through `datasets/customDatasets.ts`, and the built-in ones through `datasets/datasetCopies.ts`, which chooses between the Bundled copy and the Downloaded copy and downloads newer data, and `datasets/publishedDatasets.ts`, which says what a Published datasets file is (its shape and its checks), names every folder and path of its layout, which MythicChecker owns (its ADR 0004), and finds its Datasets by path. Which Enums are read, for which Minecraft version, is in `datasets/enumSources.ts`. The build scripts read the file with it too, so it uses nothing of VS Code. The types of the Datasets are generated from `datasets-v3.shape.json`, the Dataset shape that MythicChecker writes, into `datasets/types/generated.ts` by `pnpm run scripts`; the files beside it, and `FileType` in `fileTypes.ts`, re-export each one under the name its callers import (`SchemaOption` for `SchemaElement`). Why they are generated: [ADR 0002](adr/0002-the-dataset-types-are-generated-from-the-dataset-shape.md).

`readAndUseDatasets` in `datasetLoader.ts`, and `readPublishedDatasets`, `downloadNewerDatasets` and `deleteLeftoverStorage` in `datasetCopies.ts`, take a `DatasetHost` (`datasets/datasetHost.ts`): the folder of the Bundled copy, the storage folder, a file system over URI strings, the values kept from one run to the next, whether it is Test mode, whether it runs on the desktop or in the browser, and `fetch`. The rules stay in the core: `datasetCopies.ts` writes a download as a part file, then renames it, keeps the ETag, downloads only with `GitHub` out of Test mode, and deletes what earlier versions and crashes left in the storage; `customDatasets.ts` reads the files and links of the Custom datasets that the settings list. The extension makes the host from its `ExtensionContext`, with `workspace.fs` and `globalState`, by `datasetHostOf` in `src/common/datasets/extensionDatasetHost.ts`. The commands that add, remove and bundle Custom datasets, and the setting that lists them, are the extension's, in `src/common/datasets/customDatasetCommands.ts`.

`WorkspaceSync` in `mythicnodes/workspaceSync.ts` takes a `WorkspacePort`, as the loader takes a `DatasetHost`: it finds files, with the patterns of the settings, in the workspace or under a folder, reads their bytes, lists the open documents with their text, and hears the time of each step of a scan through `timings`. The rules stay in the core: which text it reads (the open document's, else the bytes, decoded by their BOM), and what a file or folder created, deleted or renamed, a document saved or edited, does to the store. The extension's port and its events are in `src/common/mythicnodes/utils/NodeEvents.ts`, which writes the steps of the scan to the log, where `scripts/bench/scan.ts` reads them, and draws the marks again when an event says they changed. The tests read a workspace in memory, `test/core/memoryWorkspace.ts`.

Providers register once, in `src/common/providers/registerProviders.ts`, and answer only for MythicMobs files.

The formatter keeps its own rules for keys and comments.
