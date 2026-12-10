# The Dataset catalog links to Custom datasets that their publishers host

People share **Custom datasets** through the **Dataset catalog**: one `catalog.json` in the public repo `MythicScribe/Dataset-Catalog`, which they add an entry to by pull request. An entry holds a URL and a license, and its publisher hosts the data. The maintainer reviews an entry when it is added, with CI checking every file and listing the built-in names it replaces; after that the data follows its URL and is not reviewed again. A daily check opens an issue on an entry that breaks, and a pull request to remove it 14 days later. We chose this because a single maintainer can review a listing but not every change of everyone's data, because pack authors already host their Custom datasets at URLs, and because the extension already reads a Custom dataset at a URL: the catalog only turns a pick in a list into an entry of `MythicScribe.customDatasets`.

Decided on 2026-12-09.

## Considered Options

- **The data in the catalog repo**, as DefinitelyTyped hosts its types: rejected. Every change of anyone's data would be a pull request for the maintainer, and each dataset would fall under the repo's license.
- **Pinned entries** (a commit URL and a sha256): rejected. Safer, but every update of a publisher's data would be a pull request to review.
- **npm packages with a keyword, or GitHub topics**: rejected. Nobody reviews what is listed, a GitHub search allows 10 requests a minute without a login, and an npm account is a higher bar than a pull request to a JSON file.
- **The catalog in MythicScribe-Data or in this repo**: rejected. MythicScribe-Data holds the Published datasets and nothing else (MythicChecker's ADR 0005), and this repo's pull requests are about the extension.

## Consequences

- A listed Custom dataset wins over built-in names, like every Custom dataset, and can change after its review. The extension says so where it lists the catalog.
- Each listed dataset stays under its publisher's terms; the catalog requires a `license` but accepts any.
