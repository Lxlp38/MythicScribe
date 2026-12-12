# Changelog

## [Unreleased]

### Added
- It is now possible to create specially-made comments on top of Metaskills in order for them to be treated like fully fledged mechanics, with attributes completions and the likes
  - The comment will need to have inside a `@mechanic` string
  - Only the text that is *after* the `@mechanic` string will be parsed to make the mechanic 
- `decorationOptions.specificSoundPlayback` configuration to better handle what kind of sound playback decorations should pop up. This configuration defaults to false, hiding all sound playback decoration *except* for the ones on top of Metaskills to play all sounds inside of it. If you want to hide *those* too, the `decorationOptions.soundPlayback` configuration can be set to false to hide those specifically
- Completion support for variable placeholders' meta keywords
- `MythicScribe.checks` configuration: a level (`off`, `information`, `warning` or `error`) for each kind of problem that MythicScribe shows in the Problems panel, its Checks: `duplicate-template`, `duplicate-entry` and `missing-node`. All are `off` by default. A change shows at once, without a reload. See "Checks" in the README
- `# mythicscribe-disable-next-line`, on its own row, silences the Checks named after it, or every Check with no name, on the line below it: the next row that is not a comment, and every row of a mechanic line that spans several. After it, completions offer the names of the Checks. See "Checks" in the README
- The quick fix "Disable `<check>` for this line" on each entry of the Problems panel writes that comment above the line, at its indent, or adds the Check to the comment that is there. A Finding on a comment row, such as `# @mob: Name`, has none: no comment silences a comment row
- The `unknown-name` Check, `off` by default: a mechanic, targeter, trigger, condition, inline condition, AI goal, AI target, consume effect or aura component on a mechanic line that no dataset knows, also in lists such as `conditions=[ - ... ]` and inline skills. It suggests the known name one or two letters away, if only one is. See "Checks" in the README
- The `disabled-plugin-name` Check, `off` by default: a name on a mechanic line that only plugins disabled in `MythicScribe.enabledPlugins` know, such as `model` with ModelEngine disabled. Such a name is never an `unknown-name`. See "Checks" in the README

```yaml
# This piece will not be parsed because it's before the mechanic tag
#
# @mechanic
# Describe the metaskill here.  
# ### Parameters
# @param {ParameterType} test1 - Description of what test1 does  
# @param {Material} test2 - Description of what test2 does  
# @param {value1,value2,value3} test3 - Description of what test3 does
# 
# ### Additional Information
# @author Lxlp  
# @plugin IDoubtYouWillNeedToSpecifyThis  
# @link http://example.com  
ExampleMetaskill:
  Skills:
  - message{m=<skill.test1>} @self
```
> Example of a documented metaskill
- added support for new placeholders syntax
- added support for new aura components
- Placeholder and meta keyword completions show their description and the type they return
- An option's aliases, such as `Model` for an item's `CustomModelData`, get the hover, completions and suggestions of the option, and the hover says which option they stand for. Completions offer only the option, and its hover lists its aliases
- Augment, dialog, font, spawner, graveyard and waystone files now hold Nodes, as mob and item files do: a comment such as `# @dialog: Name` links to one, Go to Definition goes to it, the `missing-node` Check warns of a name that no file defines, and the node graph shows them, each kind with a "Hide" filter. Fonts show in the graph with nothing linking to them yet: no option names a font. Which files hold Nodes now comes with the datasets, so a new MythicMobs file type holds them with no extension update. A kind with no look of its own is drawn in the graph as a grey octagon
- Custom Datasets in the format of MythicScribe's own data: `{ "shape": 3, "datasets": { "<path>": ... } }`, described in the README. The path says what each dataset is: mechanics, targeters, conditions, triggers, AI targets, AI goals, consume effects and aura components (which no Custom Dataset could add before), and enums, of every Minecraft version or of one, sounds included. At a built-in path, a mechanic replaces the built-in one of its name and an enum value the one of its key; at a new path, a dataset is added. A custom `mythic/conditionaction.json` adds condition actions. A file of another shape, and the `meta/` lists of Minecraft versions and plugins, are left out, and the logs say so
- Custom Datasets in that format can add placeholders, in `placeholders/<Plugin>.json`, and meta keywords, in `placeholders/metakeywords.json`, which no Custom Dataset could add before. A placeholder with the name of a built-in one replaces it, whatever its plugin, and a built-in placeholder that has that name as an alias loses it; a meta keyword replaces the built-in one of its keyword. Among Custom Datasets, the later one in `MythicScribe.customDatasets` wins, whatever the plugins of its placeholders. Turning the plugin off in `MythicScribe.enabledPlugins` hides the placeholders of its file
- An entry of `MythicScribe.customDatasets` without `elementType` is read by its content: a list is a bundle, an object with `shape` a Custom Dataset. A bundle can list such entries too. Entries with `elementType` are read as before
- A Custom Dataset can add schemas, file types and composed enums, so that an addon describes its own config files, as the README shows. A schema at `schemas/<name>.json` merges into the built-in one by option: an option is offered beside the built-in ones, or replaces the whole built-in option of its key, `template` and `unique` included, and one at the key of a built-in option's alias is an option of its own, which the built-in option no longer has as an alias. `meta/filetypes.json` adds file types, or replaces a built-in one whole. A file type with `nodes` makes the top-level keys of its files Nodes, with Links, Go to Definition, the Checks and its `builtInNames`: a Custom Dataset can add a kind of Node, whose files are read when the datasets load, without a restart. A composed enum at `composed/<name>.json` adds its parts after those of the built-in one, such as more items for `item`, or adds an enum that options can name. `meta/keyaliases.json` and `meta/triggertypes.json` are left out, as nothing reads them, and the logs say so
- VS Code warns of mistakes in a Custom Dataset named `*.mythicdatasets.json` and a bundle named `*.mythicbundle.json`, as you write them: a missing field, a path that no dataset has, a `build`, a `meta/` list that MythicScribe leaves out, an entry with `path` in place of `pathOrUrl`. The warnings change nothing the extension loads. In VS Code for the Web too
- `Add Custom Dataset` can add a Custom Dataset from the Dataset catalog: "From the Dataset catalog" downloads the catalog of `MythicScribe/Dataset-Catalog` on GitHub, only then, and lists its entries with their plugins, license and description. The entry you pick is added to `MythicScribe.customDatasets` with the source `Link`. Each entry is reviewed when it is added to the catalog, and its data can change afterwards. When GitHub fails, the catalog is read from jsDelivr, which can be up to 12 hours behind
- `Add Custom Dataset` can start a new Custom Dataset: "New Custom Dataset" writes a `.mythicdatasets.json` file with one example mechanic, its empty fields written out, adds it and opens it

### Changed
- Placeholders follow `MythicScribe.enabledPlugins`: turning a plugin off, such as MythicCrucible, hides its placeholders in completions, as it hides its mechanics. Before, every built-in placeholder was offered whatever the setting
- File types follow `MythicScribe.enabledPlugins`: with a plugin turned off, such as MythicRPG, a file of one of its file types, such as an archetype, has no file type, so no schema and no Nodes; it is still a MythicMobs file, and no other file type takes it. Turning the plugin back on gives the file its file type and Nodes again. A file type of a Custom Dataset follows its `plugin` the same way. Before, every file type was used whatever the setting
- An entry of the Problems panel has the severity of its Check's level, and the name of the Check as its code. Before, every one was a warning
- `decorationOptions.soundPlayback` now only handles the sound playback decoration on top of metaskills, and not those on top of sound mechanics
- With the `GitHub` dataset source, the datasets come as one file, downloaded in the background at startup and when you run "Load datasets": only when it changed, and never with `Local`. Newer datasets are used from the next start, or at once with "Reload now", file types and Minecraft versions included. A download that fails or is broken never replaces the datasets you have, and an extension update with newer built-in datasets uses those. The datasets that earlier versions downloaded, file by file, are deleted
- When GitHub is too busy, has a server error or cannot be reached, the `GitHub` dataset source asks once more through jsDelivr (`cdn.jsdelivr.net`), whose copy can be up to 12 hours older: it is used only when it is newer than the datasets you have
- The datasets have a new format, and come with the extension as one file. A datasets file that cannot be read never replaces the datasets in use. The `data` folder stays for earlier versions
- When two enabled plugins give the same name to a built-in mechanic, condition or targeter, as `enchant`, `disguise`, `undisguise`, `mount`, `owner`, `itemdurability` and `ischarged` do, both are kept. Completions offer the name once, marked with the plugins that share it, and the other names of both as usual. On a line that uses the name, the hover shows both, one after the other, and the attributes of both are suggested. With one of the plugins disabled, the name is the other's alone, and a Custom Dataset that uses the name makes it its own. Before, which one the hover showed depended on which file loaded first
- A Custom Dataset of the old format can also be written `{ "version": 2, "data": ... }`, whose attributes have the type they write. Files without a version are still read as before
- A Custom Dataset always wins over a built-in one of the same name: a mechanic named like a built-in one is the one that hovers and completions show, and an enum named like a built-in one replaces the values that both have. Before, which one won depended on which file loaded first
- A Custom Dataset that cannot be read is left out as a whole, and its error goes to the logs. Before, the mechanics of the file up to the one that failed were loaded, and an enum that failed was still offered, empty
- Reloading the datasets keeps the old ones in use until all the new ones are ready, so suggestions never come from half of them. If an error stops the new ones, the old ones stay, and the error goes to the logs
- "Load datasets" and "Reload now" no longer scan the workspace again: once the new datasets are in use, the files already read are read again with them, an open file as it is in the editor, unsaved changes included, and the others as they were last read. The workspace is scanned at startup only, if `fileParsingPolicy.parseOnStartup` is on
- A custom mechanic that extends one of a registry that does not exist, such as `nosuch:Foo`, leaves out its Custom Dataset, and the error goes to the logs. Before, the datasets stopped loading halfway
- Attributes marked `inheritable: false` in a dataset are no longer inherited by the mechanics that extend theirs. Before, every attribute was inherited. In the MythicMobs dataset this affects 14 attributes, such as Damage's `amount`, Aura's `components` and 10 of Projectile's
- Options whose values are items, reagents or enchantments, such as a mob's `Drops` or an item's `Enchantments`, now link to those nodes: the node graph shows them, and the diagnostics check them. A name that Minecraft or MythicMobs already knows, such as the material `DIAMOND`, links and shows in the graph only when a file defines a node of that name, such as a Mythic item `DIAMOND`. An enchantment name is checked against the enchantments of the Minecraft version, and a reagent name against MythicRPG's built-in reagents, such as `HEALTH` (or `HP`): any other reagent name that no file defines gives a `missing-node` warning. An entry of `Drops` may also name a droptable, which Go to Definition goes to, or a drop type such as `exp` or `money`
- The drops of a custom block (`CustomBlock.Drops`) and of an achievement's reward (`Reward.Drops`) link to items and droptables, as a mob's do. A warning about a drop that names nothing reads `Unresolved item or droptable`. Which options hold drops, the stat of a reagent's `MinValue` and `MaxValue`, and the spells of an archetype's `Bindings` now come with the datasets
- A name in an option or attribute that takes only some of your nodes gives a `missing-node` warning when it names one outside them: a spell, as in `bindSpell`, `teachSpell`, `forgetSpell`, a metaskill's `ChildSpells` or an archetype's `Bindings`, must be a metaskill with `Spell: true`, its own or its template's; a furniture an item with `Type: FURNITURE`; a block a custom block (`Type: BLOCK`) or a material. The warning comes or goes in every file as soon as such an option changes, on the node or on its template. Before, any metaskill or item of that name did
- A condition action such as `cast` links to its metaskill only on the lines of a key of conditions, such as `Conditions` or `TargetConditions`
- Only `Template` names the templates of a mob or an item, as its Schema says: `Templates` no longer does
- A stat's `ParentStats` is no longer a template: the node graph links the stat to each of them as to any other stat it names, not as to a template, and a stat named twice in it is a `duplicate-entry`, no longer a `duplicate-template`. Which options name templates, and which must not name a thing twice, now comes with the datasets
- In a file of MythicMobs with no file type, such as `MythicMobs/notes.yml`, no key holds mechanic lines, `Skills` included: their lines get no suggestions and no Go to Definition. Only the Schema of a file type says which keys hold them. Such a file keeps its highlighting, placeholders, comment suggestions and shortcuts
- Go to Definition on a name that two files define lists both
- A warning about a name that no file defines goes away as soon as another file defines it, and comes back when that file no longer does
- Delay marks, sound buttons and the Create Metaskill Documentation button stay when their file is closed and opened again
- At start-up, MythicScribe reads the workspace's files without opening them as documents, which is faster and no longer makes other YAML extensions check each one
- Typing `.` in a placeholder, as in `<caster.name.`, suggests what can follow it. Before, the suggestions came only when asked for with Ctrl+Space
- The repositories moved from `Lxlp38` to the GitHub organization `MythicScribe`: MythicScribe is now at https://github.com/MythicScribe/MythicScribe, and the `GitHub` dataset source downloads the datasets from `MythicScribe/MythicScribe-Data`. The old addresses still lead to the new ones
- A mechanic, targeter, condition, AI goal, AI target, consume effect or aura component with no options, neither its own nor any it inherits, completes as its name alone, without `{}`, as AI goals such as `float` already did. The `fly` aura component and the `clearalleffects` consume effect now do too
- The meta keywords after a variable's name, as in `<caster.var.name.`, follow the placeholder data: every scope it gives a `var.[VariableName]` placeholder gets them all, at any depth, such as `<caster.furniture.var.name.`. Before, only `caster`, `target`, `skill`, `world`, `global` and `furniture` did
- In a Custom Dataset with a `version`, or in the format of MythicScribe's own data, an attribute is a boolean, with `true` and `false` as completions, only when its `type` says so: its Java class alone no longer makes it one. Custom Datasets without a `version` still take the type from the Java class
- Which suggestions list the names that your files define, such as the spells, the furniture, the custom blocks, or the items with the materials, now comes with the datasets: a new such list needs no extension update.
- The `achievement` attribute of `grantachievement`, `incrementachievement` and `hasachievement`, and an achievement's `Parent`, now suggest the achievements that your files define. Before, they suggested none
- A Custom Dataset at a URL, and each URL that a bundle lists, keeps the last copy that could be read whole: offline, or when the URL answers with an error, a broken file or a dataset that cannot be read, such as a mechanic without its names or a bundle entry without its `pathOrUrl`, that copy loads and the logs say so. With no copy yet, the datasets that can be read load. Before, the Custom Dataset was left out. A URL that has not changed sends no new copy, except in VS Code for the Web. A copy that no window has used for 30 days is deleted
- `Add Custom Dataset` no longer asks for an element type: after the scope, it asks for a file, a URL, an entry of the Dataset catalog or a new Custom Dataset, and the entry it adds has no `elementType`, so the file is read by its content. `Create Bundle Dataset` saves a `.mythicbundle.json` file, copies each entry as it is, and the entry that takes the place of the bundled ones has no `elementType`. The pickers of `Remove Custom Dataset` and `Create Bundle Dataset` show an entry without `elementType` by its file name or URL
- Decorations, buttons above the rows, completions, Go to Definition and the Problems panel follow your files as you type. Before, they waited for a save, and a delay mark went away when its row was edited. The Problems panel waits until you pause for 300 ms, or save, so that a half-written name is not reported. `parseOnModification` in `MythicScribe.fileParsingPolicy` is now on by default: turn it off to read a file only when it is saved
- Files created, changed or deleted outside VS Code, such as by a `git pull` or another editor, are read again once they stop changing for a moment. Before, completions, Go to Definition, the node graph and the Problems panel kept what those files had until a restart. A file open in the editor keeps the editor's text, unsaved changes included. With `parseOnStartup` in `MythicScribe.fileParsingPolicy` off, only what you do in VS Code is followed
- A file that `excludeGlobPattern` or `parsingGlobPattern` in `MythicScribe.fileParsingPolicy` leaves out, such as a backup copy, is forgotten once you close it: editing or saving it still gives it decorations, completions and entries in the Problems panel while it is open. One that you create, move or rename in VS Code is not read. Before, it stayed known until a restart, and templates and the node graph could use it in place of the original. A file outside the workspace is still read when you edit, save or create it
- A change of `MythicScribe.decorationOptions` shows at once. Before, it waited for the next edit, save or change of editor

### Removed
- Deprecated `MythicScribe.enableFileSpecificSuggestions` configuration.
- `MythicScribe.diagnosticsPolicy` configuration, replaced by `MythicScribe.checks`. Where `diagnosticsPolicy.enabled` was `true`, in the user or the workspace settings, `duplicate-template`, `duplicate-entry` and `missing-node` are set to `warning` there, and where it was `false`, to `off`, so that a workspace that turned them off does not take the user's level; unless `checks` already gives them a level there

### Fixed
- A Custom Dataset at a Windows path, such as `C:/datasets/mine.json` or `C:\datasets\mine.json`, in `MythicScribe.customDatasets` or in a bundle, not loading: the path was read as a URL. A `File` entry is now a `file://` URI or an absolute path, on every system
- `Add Custom Dataset` at one scope copying the Custom Datasets of the other into it: adding one to the user settings while the workspace had a list of its own wrote the workspace's entries into the user settings. It now adds to the entries of the scope you pick
- A comment tag such as `# @randomspawn: A, B` or `# @augments: A` is highlighted like `# @mob: A`, whatever its word, where it opens the comment. Before, only `@metaskill`, `@mob`, `@item`, `@dataset` and `@stat` were. `# mail me@example.com` stays plain
- The number before an AI goal or AI target, such as `- 1 meleeattack`, is read as its priority, and the word after it as its name, which the hover shows with or without braces. Before, the number was taken for the name
- A list in the value of an attribute that holds no mechanic lines, such as `blockType{types=[ - STONE ]}`, is no longer read as mechanic lines
- Turning a plugin on or off in `MythicScribe.enabledPlugins` loads the datasets again at once, and reads the files again. Before, the change was used only after a restart
- delay decorations moving around when a newline was added at the end of the delay itself
- Issue when formatting certain list syntaxes such as
```yaml
  AugmentationSlots:
    - Type: WEAPON_GEM
      Amount: 0to1
      MaxAmount: 3
```
- Some nodes (Metaskills, Mobs etc.) not being correctly removed once the backing configuration was removed/renamed and remaining available 
  - For instance, if you wrote and then deleted a metaskill, its name would still pop up inside of completions until the extension was restarted 
- Targeters (`@`) and triggers (`~`) being suggested after a condition on a mechanic line
- Attribute completions failing on a mechanic with no key above it
- A Custom Dataset Enum with the name of an existing Enum not adding its values to it
- The `Reload Datasets` command failing, and the `Reload Datasets Now` button of the dataset update message doing nothing
- The `Check Changelogs` link of the update message pointing to a page that does not exist
- Hover, value completions and new-line completions not working inside the entries of a list, such as the `Bonuses` of an equipment set, also on the line of the dash
- No completions on a new line below a key whose name comes from a list of names, such as an attribute in an item's `Attributes`
- Completions being offered after a `#` in the first column of a line
- The variables offered below a mob's `Variables` coming from the file open in the editor instead of the one being asked about
- The variables offered below a mob's `Variables` coming from another file that defines a mob of the same name, and leaving out the changes not yet saved
- With two editors side by side, the one not in focus getting the completions and hovers of the other one's file type
- With two editors side by side, the colours of one file being drawn on the rows of the other, and an editor not in focus keeping old colours or having none
- A file whose path matches two file types getting the completions of both. Now the type whose folder or file name comes first after the MythicMobs folder counts, so `MythicMobs/Skills/Mobs/x.yml` is a metaskill file
- Changes to the `fileRegex`, `fileParsingPolicy`, `colorProviderOptions`, `nodeGraph` and `decorationOptions` settings needing a restart
- A change to the `colorProviderOptions` setting taking the colours off every open file until its next edit. They now come back at once, in their new look
- Turning `enableShortcuts` or `enableEmptyBracketsAutomaticRemoval` on or off taking effect only after switching files
- No hover on targeters (`@`), triggers (`~`) and inline conditions (`?`) on the lines of `Conditions`, `AIGoalSelectors`, `AITargetSelectors` and `ConsumeEffects`
- No hover on an attribute written after a space after `;`, as `b` in `health{a=1; b=2}`, under `Conditions`
- Go to Definition and hover finding nothing on many names the node graph knows, such as a mob's `Mount`, a spell's `ChildSpells`, the block and furniture options that name items, and `# @mob:` comments. They now read the text on screen, also when it is not saved
- `# @model: x` and `# @iteration: x` comments being read as naming a mob and an item
- Go to Definition on `recast Name` in a condition jumping as if it were `cast Name`
- An `Unresolved reagent` warning on a reagent that MythicRPG knows, such as `modifyresource{resource=HEALTH}`
- With two files that define the same name, renaming it in one making the name unknown, though the other file still defines it
- Saving a file with `skill{s=Bar}` failing when `fileParsingPolicy.parseOnStartup` is off, and sound buttons missing until all files were scanned
- The node graph going to the wrong line for a `# @mob:` comment or a stat's `ParentStats` in a node that is not the first of its file
- The warning about a template, or a random spawn's type, named twice being on the wrong line in a node that is not the first of its file
- The warnings, marks and CodeLenses of a file staying after it was deleted or renamed, or after the datasets were reloaded
- The variables of a mob not being offered to the mobs that take it as a template, when `Variables` was its last key and another node followed it
- Two items that are templates of each other breaking the lists of furniture and custom blocks
- A Custom Dataset Enum file that cannot be read stopping the completions of that Enum forever. The error is now logged, and the Enum keeps the values it could read
- Attribute completions failing when a custom dataset has an attribute with no names
- Typing and formatting slowing down by seconds in a file with a long run of blank rows or spaces, or a long word after `@` in a comment
- Completions after a placeholder with two meta keywords that take arguments, such as `<caster.var.x.indexof{value=a}.formatted.remove{value=b}.`, following the first one instead of the last
- A sound that a Custom Dataset adds to the `sound` Enum without its sound files stopping the reading of a file that plays it, so the names, links and marks of that file went missing. Such a sound now has no playback button
- Deleting a line break leaving the marks below it, such as delays and sound playback buttons, on the wrong rows
- Deleting or renaming a folder leaving the Nodes of its files, with their warnings, marks and CodeLenses. Now they are forgotten, or moved to the new path
- A folder pasted into the workspace not being read until the next scan
- Renaming a file by changing only the case of its name counting its Nodes twice on Windows and macOS
- A `fileParsingPolicy.parallelParsingLimit` that is no whole number, such as `1.5`, stopping the scan of the workspace. It is now rounded down, and the setting takes whole numbers
- Adding or removing a Custom dataset losing the mechanics that metaskills define with `@mechanic`, even with `fileParsingPolicy.parseOnStartup` turned off. The files are no longer scanned again: what is known of them is read again with the new datasets
- The schema of `MythicScribe.customDatasets` asking for `path`, where MythicScribe reads `pathOrUrl`: the entries that the commands write got a "Missing property" warning, and one written from the schema was left out. The schema now names `pathOrUrl`, and `elementType` is optional
- A bundle made by `Create Bundle Dataset` not finding the files it lists: it wrote their paths as `mine.json`, or `..\other\mine.json` on Windows, which were not read as relative to the bundle. It now writes `./mine.json` and `../other/mine.json`

## [1.7.8]

### Fixed
- Issue with badly formatted values when playing a non-complete sound mechanic via the NodeLens

## [1.7.7]

### Added
- Decorations for delay mechanics inside of metaskills, showing the accumulated delay since the start of the metaskill itself. Can be enabled via the configuration `MythicScribe.decorationOptions.delayTracking`
- Decorations for sound mechanics, controlled via the `MythicScribe.decorationOptions.soundPlayback` configuration, show a prompt to play the sound on minecraftsounds.com

### Changed
- Slightly optimized the activation time when using the GitHub Dataset source

### Fixed
- Mythic Node View's "Go To Edge" feature returning wrong range when used against the edge of a template 

## [1.7.0]

### Added
- File Type support (with Nodes, Completions, Hovers and all the good stuff) for
  - Pins
  - Custom Placeholders
  - RandomSpawns
  - Equipment Sets
  - Archetypes
  - Reagents
  - Custom MythicRPG Menus
  - Achievements
- Placeholder completions
  - Placeholder Support for nodes, completions and hovers
  - Hover and Go To Definition support for Placeholder Segments that use a Mob/Item/Custom Placeholder/Stat Id (for instance, <caster.stat.example> or <placeholder.test>)
- External Tools support
  - [AuraFX](https://aurafx.vercel.app?source=MythicScribe) by [sleepsweetly](https://github.com/sleepsweetly)
  - [MinecraftSounds](https://minecraftsounds.com/) by [Morose](https://github.com/xmorose)
- Mob Variables Completions for the variables set on upstream Templates
- Mob Options, DropOptions and DisplayOptions Completions
- Furniture and Custom Block Completions and Hovers
- Background Images for Nodes in the Mythic Node Graph for easier discernment of node types
- New MythicScribe context menu on right click on a MythicScript file
- Added datasets for MC 1.21.5

#### Commands & Configs
- `MythicScribe.putSelectionInsideInlineMetaskill` command and context menu item to put the selected text inside of an inline metaskill
- `MythicScribe.colorProviderOptions` config to customize the behavior of the color provider

#### Test Features
- Diagnostics. You can enable them by using the `MythicScribe.diagnosticsPolicy.enabled` config

### Changed
- Displayed information regarding Formatter errors should now be more concise and meaningful
- File Completions now include completions for certain keys with arbitrary values (For example, the Furniture's States or a Mob's Trades)
- Adding a Custom Enum Dataset with the same name as another loaded Enum Dataset will now merge them
- File Completions added by disabled plugins will not be shown
- Hovers for Schema Elements will also specify the plugin adding that element

### Fixed
- Condition Actions having no syntax highlighting
- Mythic Node Graph's selected element having low opacity
- Comments at the bottom of the documents being wrongfully parsed by the formatter
- Formatter not working when comments were placed on the same line as a key
- Formatter not working when comments had specific indents in specific instances
- `MythicScribe.emptybracketautomaticremoval` config not being fetched correctly
- Issue with the Node handler that prevented some nodes whose value was used in some mechanic from being linked correctly
- Revamped Node Attribute Handling: it is now (slightly) faster and correctly registers some outgoing edges that, under some circumstances, were previously ignored
  - For instance: the mechanic `projectile{onStart=SkillB;onHit=SkillB;onEnd=SkillC}` used to not register `SkillB` as an outgoing edge

### Removed
- `MythicScribe.disableAcceptSuggestionOnEnter` configuration: It was only used to send a reminder if the option was found to be enabled, but since then I have discovered how to disable it for MythicScript files by default, so if someone has it enabled, they must have manually set it as such. Under these circumstances, this configuration has become redundant

## [1.6.0]

### Added
- Parsing of workspace files for Autocompletions, Hovers and Go to Definition for Metaskills, Mobs, Items and Stats!
  - "Go to Definition" feature when ctrl+clicking
  - Autocompletions in relevant attributes' values
  - Hover support
  - You can give markdown descriptions to the metaskills to be displayed in the hovers by putting comments
  - You can prevent a file from being parsed by writing `# mythicscribe-disable file-parsing` as the first line
- VSCode-Web Compatibility
- Color Picker for the relevant attributes and options.
- Basic support for completions and hovers for conditions inside of certain mechanic attributes, such as projectile's hitconditions
#### Mythic Node Graph
- You can now open a visualization of your configurations. To do so, while in a Mythic file, click the right mouse button and select "Mythic Node Graph". After that, you will be asked about the scope of the Graph and optional filters you can decide
- Can also be accessed via the `MythicScribe.showNodeGraph` command
- Once a Graph is open, you can
  - Search for a specific node by its name
  - Select a node to see each link is had
    - Inheritance (using Templates)
      - Red edges means the node is being inherited by the target ones
      - Green edges means the node is inheriting from the target ones
    - Usage (Summoning a mob, executing a skill, giving an item...)
      - Blue edges means the node is being called by the target ones
      - Yellow edges means the node is calling the target ones
  - Right click on a node to go to its definition
  - Right click on a node to "discover" it, if the scope you selected was not "All" and some of the nodes in the scope you selected references things outside of it. In that case, the nodes will be shown in gray
- You can set up some "Decorator" in the configuration via the use of comments to make a metaskill/mob/item/stat explicitly reference another one, if you are using vskill or other mechanics that may prevent the two from being successfully linked in the node view
```yaml
# @metaskill: Example_2, Example_3
# @mob: Mob_A
Example_1:
  Skills:
  - vskill{s=Example_<random.2to3>}
```
```yaml
Mob_A:
  Variables:
    # @item
    drop: MythicDirt

    # @mob
    minion: Mob_B

    # @metaskill
    attackskill: defaultattack
```

#### Configurations
- `MythicScribe.enabledPlugins` configuration to set enabled / disabled datasets based on the plugin implementing them
- Hovers and Completions for Droptables
  - `MythicScribe.fileRegex.Droptable` configuration to define a regex to recognize Droptable files
- Hover and Completions for Stat Files
  - `MythicScribe.fileRegex.Stat` configuration to define a regex to recognize Stat files
- "Bundle" Custom Datasets
  - A Bundle json can contain references to any number of other custom dataset types
  - When a Bundle is imported as a File and not as a Link, the path of other File-sourced datasets is interpreted as "relative" to the Bundle's location
#### Datasets
- `Remove Custom Dataset` command to remove a Custom Dataset without having to edit the settings file
- `Create Bundle Dataset` command to create a Bundle Dataset based on other Custom Datasets you have previously added
- `Load Datasets` command to reload all the datasets (custom and not) manually
- `Open Logs` command to open the Extension's logs. For debugging purposes

### Changed
- Overhauled the Formatter
- Refactor of how Mechanics/Enums and Subscriptions are handled
- Regexes for files can now be found in the `MythicScribe.fileRegex` configuration. Old configurations for this are deprecated and automatically migrated
- "Local File" value inside customDatasets configurations is now called "File". When the old value is detected, it is automatically migrated
- Formatter now removes whitespace from empty lines  
- Datasets: Now both Mechanics and Enums can be downloaded and cached from the Repository when using the GitHub dataset source.
- Slightly increased performances when operating on very big files

### Fixed
- Error with the formatter's indentation when the config file actual indentation is 1
- Syntax error when a list of attribute values is spread across multiple lines
- Error with text formatting where comments could still end up being formatted, with some of the text spilling over the commented line
- Error where completions would continue to be shown repeatedly when accepting completions on mechanic-like objects that do not have attributes
- Completions being activated even when after a comment in some cases
- Many errors with the GitHub dataset source option
- Some enums not displaying their aliases for their values, if they had any. Only applies to particle and equipslot
- Attributes' values completions not working when the attribute was on a different line from its mechanic


#### Metaskill Description Example
```yaml
# Hello World!
#
# How is it going?
#
# ## Attributes:
# ---
#
# This is a table btw
# | Column 1 | Column 2 |
# |----------|----------|
# | Value 1  | Value 2  |
# | Value 3  | Value 4  |
example_skill:
  Skills:
  - message{m="This is an example!"} @self
```

#### Example Bundle 1: Bundle.json
```json
[
    {
        "elementType": "Mechanic",
        "pathOrUrl": "./test.json"
    },
    {
        "elementType": "Enum",
        "pathOrUrl": "./testenum.json"
    },
    {
        "elementType": "Bundle",
        "source": "Link",
        "pathOrUrl": "https://raw.githubusercontent.com/Lxlp38/LxMythicUtilities/refs/heads/main/Datasets/LxMythicUtilities_DatasetBundle.json"
    }
]
```
> Bundle.json Example  
>
> You can specify a "File" Source to fetch dataset from a local json file.
>
> You can specify a "Link" source to fetch datasets from a link. The link must lead to a raw json object. 
>
> If the path starts with a `.`, it will be treated as a relative path, and will not require a source to be specified. For instance, "./test.json" and "./testenum.json" will be fetched from the same directory the bundle is in.
> 
> When a path is detected as being relative, its source will be considered to be the same to the bundle's. So, if the bundle is a local file, the relative path will be calculated from the bundle's location on the machine. If the bundle is a link, the relative path will be appended to the bundle's link directory
> 
>> Of course, you can add ".." and other/directories/toYourFile.json like you would do with any other relative path
>
> You can use the `Create Bundle Dataset` command to create a bundle dataset from other datasets you have imported  

#### Example Bundle 2: LxMythicUtilities_DatasetBundle.json
```json
[
    {
        "elementType": "Mechanic",
        "pathOrUrl": "./Mechanics/LxMythicUtilitiesMechanics.json"
    },
    {
        "elementType": "Enum",
        "pathOrUrl": "./Enums/LxMythicUtilities_Enum_TableMechanic_Mode.json"
    },
    {
        "elementType": "Enum",
        "pathOrUrl": "./Enums/LxMythicUtilities_Enum_UtilityChangeItemStack_Operation.json"
    },
    {
        "elementType": "Enum",
        "pathOrUrl": "./Enums/LxMythicUtilities_Enum_UtilityRelocationAlign_Mode.json"
    }
]
```
```
📦Datasets
 ┣ 📂Enums
 ┃ ┣ 📜LxMythicUtilities_Enum_TableMechanic_Mode.json
 ┃ ┣ 📜LxMythicUtilities_Enum_UtilityChangeItemStack_Operation.json
 ┃ ┗ 📜LxMythicUtilities_Enum_UtilityRelocationAlign_Mode.json
 ┣ 📂Mechanics
 ┃ ┗ 📜LxMythicUtilitiesMechanics.json
 ┗ 📜LxMythicUtilities_DatasetBundle.json
```
> This is the bundle that is being imported as a link from the Bundle.json Example
> 
> While it could use absolute paths just as well, it is using relative paths for its links
> 
> This means that it will work both if you import it like Bundle.json is doing, as a link, or if you clone the whole repository and import it as a local file, since the relative paths will resolve correctly in both cases 


## [1.5.0]

### Added
- MythicEntity Enum And Completions
- AITargets Completions and Hovers
- AIGoals Completions and Hovers
- Lambda Enum Datasets: by specifying a comma (`,`) separated list of values for an attribute's enum, an enum will be registered when the attribute is loaded and autocompletions will suggest those values
- Added Enums to Custom Datasets: new Enum files can be registered to use for your other Custom Datasets.
  - The "Lambda Enum Datasets" feature already allows you to put arbitrary values as the attribute's enum in order to create a quick dataset, but with Custom Enum Datasets you can also add descriptions to the values, while also being able to reference the same Enum Dataset from multiple attributes if need be

### Changed
- Refactor of how Enums are handled in order to allow for a dynamic addition
- Changed VSCode compatible version from 1.94 to 1.93 to allow compatibility with Cursor

### Fixed
- Hovers and attribute completions not showing up (or showing up incorrectly in some instances) for attributes that are not on the same line as the mechanic/targeter/condition they reference
- Targeters can now autocomplete and show hovers when used as the value of an attribute


## [1.4.0]

### Added
- "Format Document" Feature.
  - Should be good to use, but let me know if it behaves wrongly
  - Will also change document indentation based on the `editor.tabSize` config
- Item Triggers
- Enhanced Autocompletion for Item triggers:
  - Furniture triggers only will be displayed when inside FurnitureSkills
  - Block triggers only will be displayed when inside CustomBlockSkills
- Multiple datasets and associated autocompletions for mechanic attributes

### Fixed
- Attribute values completions not working on invocation 
- MechanicLine completions popping up after a comment. For now this has been patched by detecting the presence of the "#" or the "<#" characters on the same line before the cursor position 
- Skill mechanics written in the skill:MetaSkill syntax now get autocompletions
- Autocompletions for list completions showing elements already put in the line (for instance, suggesting to put another mechanic on a line that already has one)


## [1.3.0]

### Added
- Custom Datasets (Experimental!) Feature: you can specify a file on your system or an url online as a new dataset for mechanics/conditions/targeters/triggers. This means that:
  - As an user: you can add your custom metaskill as a new mechanic (skill:yourCustomMetaSkill) and put the skill parameters as attributes in order to get your metaskill to autocomplete
  - As a plugin developer: you can make datasets for your mythicmobs extension and make your users use it (or, well, another choice would be to make a pull request and put the dataset directly on the MythicScribe repo)
- New datasets can be added either
  - Via the config `MythicScribe.customDatasets`
  - Via the command `MythicScribe.addCustomDataset`
- Syntax Highlighting for Template
- "Plugin" section to Mechanics/Targeters/Conditions/Triggers' Hovers, to specify from which plugin they are from

### Fixed
#### Syntax Highlighting 
- Unquoted strings not being recognized once a . or a space is used inside of them
- Closing placeholders (like `</red>`) not being recognized

### Changed
- Changed how mechanics/conditions/triggers/targeters datasets are stored and handled
- Changed some URI related stuff as a first step towards web compatibility

### Removed
- Check on startup for every mythicscript file (It was just an aesthetic feature, as file are checked again once they are opened)
- Theme enforcing


## [1.2.1]

### Fixed
- Yaml files not having autocompletions and hovers when the mythicscript syntax was disabled

### Removed
- Removed <> from auto-closing pairs and highlighted brackets


## [1.2.0]

### Added
- Lots of completions for file-specific fields
- Added a default value of "false" for editor.acceptSuggestionOnEnter for MythicScript 

### Changed
#### Datasets
- Changed dataset source from Spigot to Paper
- Changed supported Minecraft version (and added check to make sure the selected one is not invalid)
  - Removed 1.20.1
  - Removed 1.20.2
  - Added 1.20.5
  - Added 1.20.6
#### Syntax
- Writing < now automatically writes <>
- You can press < while having an area of text selected to surround it with <>
- You can press ( while having an area of text selected to surround it with ()
#### Others
- Refactor of how file-specific autocompletions are generated
- Now mechanics/conditions/targeters/triggers and attributes' names are no longer only in lowercase
- Minor refactor for how mechanics/conditions/targeters/triggers/attributes are fetched from the datasets
- Minor refactor for how attribute inheritance is handled

### Fixed
- Syntax Highlighting: yaml keys being wrongly recognized if using a : inside an attribute
- Syntax Highlighting: placeholders are now detected more effectively when inside attribute values
- Some triggers that needed specific casing to work now being autocompleted correctly by virtue of all mechanics/conditions/targeters/triggers now being completed with the original casing
- Local datasets not being loaded if an error occurred while fetching github datasets


## [1.1.0]

### Added
- Autocompletions on invocations for file enums (For instance, now an Item File's Id will complete as a list of materials also when pressing ctrl + space)
- DamageCause completion for DamageModifiers
- Config to set which datasets to use, based on minecraft version (apply to spigot ones and sounds)
  - `MythicScribe.minecraftVersion` is the config
- Datasets for minecraft versions
  - latest
  - 1.19.4
  - 1.20.1
  - 1.20.2
  - 1.20.4
  - 1.21.1

### Changed
- Default setting for mythicscript language regarding editor.tabSize (now 2) and editor.insertSpaces (now true)

### Fixed
- Curly brackets auto-closing too late inside attribute values

## [1.0.1]

### Fixed
- Error with nameids matching that made onTimer and onSignal become nameids
- Error with syntax highlighting for comments
- Error with hovers providing the wrong information on certain occasions


## [1.0.0]

### Added
- MythicScript file types and syntax highlighting
  - `MythicScribe.enableMythicScriptSyntax` config to determine whether the extension should automatically convert the document types from yaml to MythicScript if it's recognized as a MythicMobs file. This does not change the file or its extension in any way, while also enabling mythic-specific syntax highlighting

- Mob file support for completions and hovers
- Item file support for completions and hovers
  - `MythicScribe.regexForItemFile`: Determines which files are recognized as Items files based on a custom regex


## [0.3.0]

### Added
- `MythicScribe.attributeAliasUsedInCompletions` config, to set which attribute alias to use for completions. Defaults to `main`
- `true`/`false` snippet for Boolean attributes and Metaskill Boolean Fields
- A LOT of snippet completions for attributes whose value must be an element from an enum. As of now the support is only partial, and it will be added gradually over time.
- New datasets for completions:
  - audiences
  - equipslot
  - particles
  - statmodifiers
  - spigot attributes
  - spigot attributes operations
  - barcolor
  - barstyle
  - blockface
  - damagecause
  - dragonbattlerespawnphase
  - dye
  - enderdragonphase
  - entitytype
  - gamemode
  - material
  - potioneffecttype
  - spawnreason
  - worldenviroment
  - sounds

## Fixed
- triggers, targeters and inline conditions completions behaving inconsistently once invoked
- conditions completions inserting an extra space before the condition name if triggered by inputting "-" manually


## [0.2.0]

### Added
- Triggers support

### Changed
- Updated the way the mechanics/targeters/conditions are fetched from the dataset
- Condition Actions suggestions have been improved
- Default regexes for file specific features now check for the presence of a / or \ before and after the directory name

### Fixed
- Small issue with the shortcuts regex
- GitHub dataset not being correctly loaded for hover information


## [0.1.1]

### Fixed
- mechanic completions showing alongside mechanic line completions (@, ?)
- "automatic brackets removal" now has a 0.5 seconds cooldown, as to not stop undo operations

### Changed
- changed how subscriptions (completions, hovers, text listeners etc.) are registered: now they are dynamic, being unloaded when a document is not valid (not a mythicmob one) and loaded when it is. This should improve performance and allow notifications to be shown at better timings


## [0.1.0]

### Added
- added functionality to automatically download new datasets from github. Can be configured via `MythicScribe.datasetSource`
- added ModelEngine dataset
- added Shortcuts functionality
- added [scope].[type].[name]= shortcut for setvariable
  - scope can be
    - c for caster
    - t for target
    - w for world
    - g for global
    - s for skill
  - type can be
    - i for Integer (if no .[type] is used, this is the default)
    - f for Float
    - d for Double
    - s for String
  - name is the name of the variable
  - `MythicScribe.enableShortcuts` to enable or disable this feature
- `MythicScribe.enableFileSpecificSuggestions` config to determine if file specific suggestions (metaskill files, mob files) should be shown
- `MythicScribe.disableAcceptSuggestionOnEnter` config to set the reminder to disable `editor.acceptSuggestionOnEnter` should be shown

### Fixed
- Attribute autocompletions no longer stop default autocompletions from showing up when called
- Mechanic autocompletions do pop up once default autocompletions are called after a `-` symbol
- Some keys that should have allowed for mechanic completions and hovers (FurnitureSkills and the likes) now do, in fact, allow for mechanic completions and hovers
- MechanicLine autocompletions (@, ~) popping up inside attributes when pressing space
- Mechanics with a colon (:) inside the name not being recognized
- Non-inheritable attributes being shown in attribute completions


## [0.0.2]

### Added
- Autocompletion for mechanic line components (@, ?, ~)
- Support for inline metaskills
  - By writing `=[` a new completion will be displayed, allowing you to write down the syntax for inline metaskills
- By writing a `;` after either another `;` or a `{` now deletes the newly added character and brings up attribute suggestions
- Moving the cursor to the right of empty curly brackets `{}` now deletes the brackets and puts a space. Enabled by default, can be configured in `MythicScribe.enableEmptyBracketsAutomaticRemoval` 
  - `  - mechanic{}` --> `  - mechanic `
- added `regexForMythicmobsFile` config, which allows you to define a custom regex to determine which files are MythicMobs ones based on their path matching the regex
- added `regexForMetaskillFile` config, which allows you to define a custom regex to determine which files are Metaskill files based on their path matching the regex
- hover support for Metaskill components

### Fixed
- Inline Conditions showing their completions alongside mechanics


## [0.0.1]
- Initial Release

### Added
- Hover and Completions support for
  - Mechanics
  - Conditions
  - Targeters
  - Inline Conditions
  - Attributes
- Completions for Composite Conditions