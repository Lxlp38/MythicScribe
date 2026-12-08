# The Dataset types are generated from the Dataset shape

MythicChecker decides the **Dataset shape** in its `dataset_contract.py` (its ADR 0004), and its repo stays private because it reads the Plugins' private code (its ADR 0005). The two repos stay apart. MythicChecker exports the shape as a JSON Schema, `datasets-v3.shape.json`, which it writes at the root of this repo, where it is committed; the Dataset types in `src/common/datasets/types/` are generated from it, and CI fails when the newest **Published datasets** do not fit it. We did this because the types were a hand copy of the contract that drifted (the `sounds` of the `sound` Enum, the `type` of an Enum's `argument`), and each change of the shape took a pair of branches, one in each repo.

Decided on 2026-12-08.

## Considered Options

- **One repo**, either way: rejected. Merged into this one, MythicChecker's run logs and its history, which hold Plugin code, would be public, and its GitLab token would sit in a repo that outside contributors may one day push to. Merged the other way, this repo would stop being public and would share a private repo's $12 of runner time a month.
- **The hand copy, with a test**: rejected. A test that type-checks a sample of the data finds a missing field, not a wrong optional one, and the copy still drifts.
- **The contract in MythicScribe-Data**: rejected. That repo holds the Published datasets and nothing else (MythicChecker's ADR 0005), and moving the Python there would not end the copy.
- **The shape published beside the data, in MythicScribe-Data**: rejected. The types are generated from the committed shape by `pnpm run scripts`, which packaging runs too, and a change of shape that is under way has no published build yet.

## Consequences

- What neither JSON Schema nor TypeScript can say, such as the contract's rule that a `section` has `keys`, stays in MythicChecker, where it fails a run.
- When MythicChecker adds a field, CI here fails on every pull request until MythicChecker writes the new `datasets-v3.shape.json` here and the types are generated again. Only someone with a MythicChecker checkout can do that.
- **Custom datasets** are not checked against the shape when the extension runs.
