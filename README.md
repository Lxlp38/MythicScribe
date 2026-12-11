<div align="center"><img src="./assets/icon.png" height=120></div>
<div align="center"><h1>MythicScribe</h1></div>

<div align="center">
    <a href="https://github.com/MythicScribe/MythicScribe/releases">
      <img alt="GitHub Release" src="https://img.shields.io/github/v/release/MythicScribe/MythicScribe">
    </a>
    <a href="https://github.com/MythicScribe/MythicScribe/blob/master/LICENSE.txt">
      <img alt="GitHub License" src="https://img.shields.io/github/license/MythicScribe/MythicScribe">
    </a>
</div>

<div align="center">
    <a href="https://marketplace.visualstudio.com/items?itemName=Lxlp.mythicscribe">
      <img alt="Visual Studio Marketplace" src="https://vsmarketplacebadges.dev/version-short/Lxlp.mythicscribe.png">
    </a>
    <a href="https://discord.gg/UgcPG5ADDe">
        <img src="https://discordapp.com/api/guilds/1303771917022658591/widget.png?style=shield" alt="Discord Link"/>
    </a>
</div>

<div align="center">
A Visual Studio Code extension that connects your MythicMobs configurations with its documentation.
</div>
<div align="center">
It provides hover text with information about the pointed object and offers autocompletions for some of its syntax
</div>

- [Features](#features)
  - [Syntax Highlighting](#syntax-highlighting)
  - [Autocompletions](#autocompletions)
  - [Hover Information](#hover-information)
  - [Formatter](#formatter)
  - [File Parser](#file-parser)
    - [Go To Definition](#go-to-definition)
    - [Created Skill/Mobs/Items/Stats Autocompletions](#created-skillmobsitemsstats-autocompletions)
  - [Config Visualization](#config-visualization)
- [Checks](#checks)
- [Custom Datasets](#custom-datasets)
- [Known Issues](#known-issues)
- [Dev Builds](#dev-builds)
- [Credits and Acknowledgements](#credits-and-acknowledgements)


# Features

## Syntax Highlighting
![Syntax Highlighting Demo](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/syntax-highlighting-demo.png)

## Autocompletions
![Autocompletion Demo](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/autocompletion-demo.gif)
![Autocompletion Demo](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/autocompletion2-demo.gif)
![Color Picker](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/ColorPicker-demo.gif)

## Hover Information
![Hover Demo](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/hover-demo.gif)

## Formatter
![Formatter Demo](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/formatter-demo.gif)

## File Parser
### Go To Definition
![Go To Definition](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/GoToDefinition-demo.gif)
### Created Skill/Mobs/Items/Stats Autocompletions
![Node Autocompletions](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/NodeAutocompletion-demo.gif)

## Config Visualization
![Node Graph](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/NodeGraph-demo.gif)
![Node Go To Definition](https://raw.githubusercontent.com/MythicScribe/MythicScribe/refs/heads/master/demos/NodeDefinition-demo.gif)


# Checks

MythicScribe can look for problems in your config files and show them in the Problems panel. Each kind of problem is a Check, and the `MythicScribe.checks` configuration gives each one a level: `off`, `information`, `warning` or `error`. Every Check is `off` by default.

```json
"MythicScribe.checks": {
  "duplicate-template": "warning",
  "duplicate-entry": "warning",
  "missing-node": "error",
  "unknown-name": "warning",
  "disabled-plugin-name": "information"
}
```

| Check | What it reports |
| --- | --- |
| `duplicate-template` | A template given twice in one config |
| `duplicate-entry` | The same name twice in a list that must be unique, such as a stat's `TriggerStats` |
| `missing-node` | A name of a mob, item, metaskill or the like that no file defines |
| `unknown-name` | A name on a mechanic line that no dataset knows: a mechanic, `@targeter`, `~trigger`, condition, `?inlinecondition`, AI goal, AI target, consume effect or aura component, also in lists such as `conditions=[ - ... ]` and an inline skill's `[ - ... ]` |
| `disabled-plugin-name` | A name on a mechanic line that only plugins turned off in `MythicScribe.enabledPlugins` know, such as `model` with ModelEngine off. It is never an `unknown-name` |

Each entry of the Problems panel has its Check as its code. A change of the levels shows at once.

`unknown-name` suggests the known name of the same kind that is one or two letters away, if only one is: "Unknown mechanic `damge`. Did you mean `damage`?". `warning` is a good level for it, since MythicMobs rejects an unknown mechanic. A word with a placeholder (`<...>`) in it is not checked. When the name is right, as for a plugin that the datasets do not cover, add a [Custom Dataset](#custom-datasets) that has it, set the Check to `"off"`, or write the comment below above the line. A new Custom Dataset takes the warning away at once.

`disabled-plugin-name` names the disabled plugins that know the name: "`model` is a mechanic of ModelEngine, which is disabled in `MythicScribe.enabledPlugins`.". `information` is a good level for it, since you chose to disable the plugin. Turning the plugin on or off in `MythicScribe.enabledPlugins` loads the datasets again, and the entry comes or goes.

A comment on its own row silences Checks on the line below it: on the next row that is not a comment, and on every row of a mechanic line that spans several. Name the Checks after it, separated by commas or blanks; with no name, it silences every Check.

```yaml
Skills:
# mythicscribe-disable-next-line missing-node
- skill{s=SkillOfAnotherServer} @self
```

After `# mythicscribe-disable-next-line `, completions offer the names of the Checks. The quick fix "Disable `<check>` for this line" of each entry of the Problems panel writes the comment above the line, or adds the Check to the comment that is there. A Finding on a comment row, such as `# @mob: Name`, has no such fix: no comment silences a comment row.

# Custom Datasets

You can add your own mechanics, conditions, targeters, triggers, AI goals, AI targets, consume effects, aura components, enums, schemas, file types, composed enums, placeholders and meta keywords. A custom dataset is a JSON file, on your system or online, in the format of MythicScribe's own data: each dataset under its path.

The `Add Custom Dataset` command adds a file, a URL, an entry of the Dataset catalog, or a new custom dataset that it starts for you: a `.mythicdatasets.json` file with one example mechanic, which it opens. You can also list the files in the `MythicScribe.customDatasets` configuration.

The Dataset catalog, [MythicScribe/Dataset-Catalog](https://github.com/MythicScribe/Dataset-Catalog), lists custom datasets and bundles that others publish and host. `Add Custom Dataset` downloads it when you pick "From the Dataset catalog", never at startup, and shows each entry with its plugins, license and description; the one you pick is added as a link, which `Remove Custom Dataset` removes. Each entry is reviewed when it is added to the catalog, and its data can change afterwards. To list your own, open a pull request there.

```json
{
  "shape": 3,
  "datasets": {
    "mechanics/MyPlugin.json": [
      {
        "plugin": "MyPlugin",
        "class": "MyMechanic",
        "name": ["mymechanic", "mm"],
        "description": "What it does",
        "link": "https://example.com",
        "attributes": [
          { "name": ["amount", "a"], "type": "integer", "description": "How many", "default_value": "1" },
          { "name": ["block"], "type": "enum", "enum": "material", "description": "", "default_value": "" },
          { "name": ["mobs"], "type": "list", "of": "mob", "description": "", "default_value": "" },
          { "name": ["mode"], "type": "enum", "values": ["SET", "ADD"], "description": "", "default_value": "" },
          { "name": ["level"], "type": "integer", "values": [{ "from": 1, "to": 10, "step": 1 }], "description": "", "default_value": "" }
        ]
      }
    ],
    "mythic/mymode.json": { "FIRST": { "description": "The first mode" } },
    "versions/26.4/minecraft/sound.json": { "my.custom.sound": { "description": "", "sounds": [] } },
    "placeholders/MyPlugin.json": {
      "caster.mystat": { "aliases": ["caster.ms"], "description": "What it returns", "returnType": "Integer" }
    },
    "placeholders/metakeywords.json": [
      { "keyword": "twice", "originType": "INTEGER", "returnType": "INTEGER", "returnValue": "The value times two" }
    ]
  }
}
```

- `shape` is 3, the shape of MythicScribe's data. A file of another shape is left out, and the logs name it and its shape.
- The path says what a dataset is. Mechanics are in `mechanics/`, `targeters/`, `conditions/`, `triggers/`, `aitargets/`, `aigoals/`, `consumeeffects/` and `auracomponents/`, a list per plugin (`mechanics/MyPlugin.json`). Enums are in `mythic/`, for every Minecraft version, or in `versions/<version>/`, for that Minecraft version alone, as are the sounds of `versions/<version>/minecraft/sound.json`. An enum's name is that of its file, and its values are an object: `{ "VALUE": { "description": "What it is" } }`.
- A mechanic needs `name` and `class`, and each attribute needs `name`. An attribute's `type` is `boolean`, `string`, `integer`, `float`, `vector`, `rgb`, `enum`, `list`, `section`, `map` or `tuple`. `enum` and `of` hold the name of an enum, in lower case; `of` can also be a built-in type, such as `boolean`. `values` lists the values instead, and can hold ranges, where `decimals` sets how many decimals each number is written with. `codeType`, the Java class, is optional: hovers show it in place of the type.
- `mythic/conditionaction.json` adds condition actions.
- A schema, at `schemas/<name>.json`, holds the options of a file type, or of a section, as MythicScribe's own schemas do. `"template": true` makes an option name the templates of the Node, and `"triggers"` the trigger types its mechanic lines run on, which the triggers that `implements` them offer.
- `meta/filetypes.json` holds file types by key: `folder`, `file` or `identifiers` say where its files are, `schema` the path of its schema below `schemas/`. With `"nodes": true` the top-level keys of its files are Nodes, which Links, Go to Definition, the Checks and the node graph know, and `builtInNames` names the enum of the names that no file has to define. The files of a new kind of Node are read when the datasets load, without a restart. With its `plugin` turned off in `MythicScribe.enabledPlugins`, a file type gives its files no file type, built-in ones too: no schema and no Nodes.
- A composed enum, at `composed/<name>.json`, is made of parts, such as `{ "source": "nodes", "fileType": "mywidget" }` for the Nodes of a file type, or `{ "source": "values", "values": ["A", "B"] }`. At the name of an enum that is not composed, it is left out.
- Placeholders are in `placeholders/`, by their names, a file per plugin (`placeholders/MyPlugin.json`), and meta keywords in the list of `placeholders/metakeywords.json`. A meta keyword follows the placeholders whose `returnType` is its `originType`, or every one with `ALL`. The placeholders of a plugin turned off in `MythicScribe.enabledPlugins` are hidden, built-in ones too: the file's name is the plugin's, written as the setting writes it (`MythicMobs`).
- Every list of `meta/` but `meta/filetypes.json` is left out: `meta/minecraftversions.json` and `meta/plugins.json`, which a custom dataset cannot add to, and `meta/keyaliases.json` and `meta/triggertypes.json`, which nothing reads. A path that no kind of dataset has is left out too. The logs say so, and the rest of the file loads.
- Each dataset has the fields of MythicScribe's own data. Write an empty value (`""`, `null`, `[]`) for a field you have nothing for, as the example mechanic of `Add Custom Dataset` does with `"description": null`, `"link": ""` and `"attributes": []`.
- Name a custom dataset `<name>.mythicdatasets.json`, and a bundle `<name>.mythicbundle.json`, and VS Code warns of mistakes as you write them: a missing field, a path that no dataset has, a `meta/` list that is left out. The warnings change nothing the extension loads: it reads what it can, and the logs say what it left out.

A custom dataset wins over a built-in one, and at a path of its own, a dataset is added:

- A mechanic with the name of a built-in one replaces it.
- An enum with the name of a built-in one adds its values to it, replacing those they share. At `composed/<name>.json`, a composed enum's parts come after those of the built-in one, such as more items for `composed/item.json`.
- A schema at the path of a built-in one, such as `schemas/mob.json`, merges into it by option: its options are offered beside the built-in ones, and one at the key of a built-in option replaces the whole option. An option at the key of a built-in option's alias is an option of its own, and the built-in option loses that alias.
- A file type at the key of a built-in one replaces the whole file type.
- So to change a built-in option or file type, copy every field of the built-in entry and change what you need: a field you leave out is gone.
- A placeholder with the name of a built-in one replaces it, whatever its plugin, and a built-in placeholder that has that name as an alias loses it. A meta keyword replaces the built-in one of its keyword.
- Among custom datasets, the later one wins: a placeholder or a meta keyword replaces the one of an earlier custom dataset, whatever their plugins. The order is that of `MythicScribe.customDatasets`, with a bundle's entries in its place.

A dataset that cannot be read is left out, and its error goes to the logs. A custom dataset online, and each online file of a bundle, keeps the last copy that could be read whole: when the URL cannot be reached, or answers with an error, a broken file or a dataset that cannot be read, such as a mechanic without its names, that copy is used, and the logs say so. With no copy yet, the datasets that can be read are used. A copy that no window has used for 30 days is deleted.

In `MythicScribe.customDatasets`, an entry is `{ "source": "File", "pathOrUrl": "file:///C:/datasets/mine.mythicdatasets.json" }`, where an absolute path such as `C:/datasets/mine.mythicdatasets.json` or `/home/me/mine.mythicdatasets.json` works too, or `"source": "Link"` with a URL. A file that holds a list is read as a bundle, an object with `shape` as a custom dataset. A bundle lists entries as the configuration does, and a path in it that starts with `.` is relative to the bundle, such as `"./mine.mythicdatasets.json"`. The `Create Bundle Dataset` command writes a bundle of the entries you pick, and can put it in their place.

Files of the old format are still read, though nothing makes them any more: a file holds one dataset, a list of mechanics or an enum's values, bare or as `{ "version": 2, "data": ... }`, and its entry names its `elementType` (`Mechanic`, `Condition`, `Targeter`, `Trigger`, `AIGoal`, `AITarget`, `ConsumeEffect` or `Enum`), which `Create Bundle Dataset` keeps. In a file without `version`, an attribute takes its type from its Java class. Earlier versions of MythicScribe read neither files with a `version` nor files with a `shape`.


# Known Issues

* When using the formatter, yaml comments put in awkward places may be misplaced.


# Dev Builds

A dev build is the extension as it is on `master`, or on a pull request, before a release. Install it with `Extensions: Install from VSIX...`.
- The newest dev build is always [mythicscribe-dev.vsix](https://github.com/MythicScribe/MythicScribe/releases/download/dev/mythicscribe-dev.vsix), on the [Dev Build release](https://github.com/MythicScribe/MythicScribe/releases/tag/dev): the newest commit on `master` whose checks passed.
- Each commit on `master` and each pull request also has its build as an artifact of its [CI run](https://github.com/MythicScribe/MythicScribe/actions/workflows/ci.yml). Downloading an artifact needs a GitHub login; it comes zipped, with the .vsix inside, and expires after 90 days.

How dev builds are published: [docs/releasing.md](docs/releasing.md#dev-builds).


# Credits and Acknowledgements
- [@maecy](https://twitter.com/maecy_official?s=21&t=ZBZ5BDKcoa6LYFwgd690_A), for creating and providing this extension's ⭐awesome⭐ icon and the [Stellius Team](https://stellius.net/) in general for the collaboration!
- MythicScribe is integrated with some External Tools:
  - [AuraFX](https://aurafx.vercel.app?source=MythicScribe) by [sleepsweetly](https://github.com/sleepsweetly)
  - [MinecraftSounds](https://minecraftsounds.com/) by [Morose](https://github.com/xmorose)
- [Game-icons.net](https://game-icons.net/) for the awesome icons used in the Node View! All images are licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). In particular, the icons used have been made by
  - [Delapouite](https://delapouite.com/)
    - [mob](/assets/nodegraph/mob.png) ([source](https://game-icons.net/1x1/delapouite/spiked-dragon-head.html))
    - [placeholder](/assets/nodegraph/placeholder.png) ([source](https://game-icons.net/1x1/delapouite/price-tag.html))
    - [stat](/assets/nodegraph/stat.png) ([source](https://game-icons.net/1x1/delapouite/upgrade.html))
    - [pin](/assets/nodegraph/pin.png) ([source](https://game-icons.net/1x1/delapouite/pin.html))
    - [block](/assets/nodegraph/block.png) ([source](https://game-icons.net/1x1/delapouite/cube.html))
    - [achievement](/assets/nodegraph/achievement.png) ([source](https://game-icons.net/1x1/delapouite/round-star.html))
  - [Lorc](https://lorcblog.blogspot.com/)
    - [metaskill](/assets/nodegraph/metaskill.png) ([source](https://game-icons.net/1x1/lorc/scroll-unfurled.html))
    - [item](/assets/nodegraph/item.png) ([source](https://game-icons.net/1x1/lorc/sword-spade.html))
    - [droptable](/assets/nodegraph/droptable.png) ([source](https://game-icons.net/1x1/lorc/swap-bag.html))
    - [randomspawn](/assets/nodegraph/randomspawn.png) ([source](https://game-icons.net/1x1/lorc/rally-the-troops.html))
    - [equipmentset](/assets/nodegraph/equipmentset.png) ([source](https://game-icons.net/1x1/lorc/battle-gear.html))
    - [archetype](/assets/nodegraph/archetype.png) ([source](https://game-icons.net/1x1/lorc/strong.html))
    - [spell](/assets/nodegraph/spell.png) ([source](https://game-icons.net/1x1/lorc/magic-swirl.html))
    - [menu](/assets/nodegraph/menu.png) ([source](https://game-icons.net/1x1/delapouite/hamburger-menu.html))
  - Caro Asercion
    - [furniture](/assets/nodegraph/furniture.png) ([source](https://game-icons.net/1x1/caro-asercion/armchair.html))
    - [reagent](/assets/nodegraph/reagent.png) ([source](https://game-icons.net/1x1/caro-asercion/round-potion.html))
  - Skoll
    - [sound waves](/assets/utils/minecraftsounds.png) ([source](https://game-icons.net/1x1/skoll/sound-waves.html))