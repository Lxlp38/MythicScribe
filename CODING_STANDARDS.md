# Coding standards

Read during review. These are judgement calls; what a tool can check is in ESLint, knip and the tests, and CI runs them.

## One home per question

A rule about a config file lives in its home module, listed in [docs/architecture.md](docs/architecture.md). Flag a change that works out the same answer somewhere else: a second reader of rows, comments, keys, mechanic lines or Links, a second table from Enum to kind of Node, a second place that keeps or forgets a document's data. The fix is to ask the home module, or to move the rule into it.

## Plain text in, plain data out

New code that reads a config file takes plain text (and a file type, a URI where it needs one) and returns plain data, so a test needs no VS Code document. Drawing, CodeLenses and warnings read from the document store. Flag new code that reads `vscode.TextDocument` or the active editor where the text would do.

## Glossary words

Names, comments and test names use the words of [GLOSSARY.md](GLOSSARY.md) and not the words it lists under _Avoid_: Link, not edge or reference; Node, not entry or object. A library's own word is fine where the code talks to that library, such as Cytoscape's edges in the node graph.

## What users notice goes in the changelog

A change to what a user sees (a suggestion, a hover, a warning, a Link, a setting) has a line in `CHANGELOG.md`. Flag a line that claims a change no user reaches with the bundled data: for a fix in a dataset's code, check in `datasets-v3.json` that some entry takes that path.

## A fixed bug has a test that failed before

A bug fix comes with a test that fails without the fix, committed before or with the fix and named after the behaviour it checks.
