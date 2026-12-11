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

You can add your own mechanics, conditions, targeters, triggers, AI goals, AI targets, aura components, enums, schemas, file types, composed enums, placeholders and meta keywords with the `Add Custom Dataset` command or the `MythicScribe.customDatasets` configuration. A custom dataset is a JSON file, on your system or online, in the format of MythicScribe's own data: each dataset under its path.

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
          { "name": ["amount", "a"], "type": "integer", "description": "How many", "default_value": "1" }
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
- The path says what a dataset is. Mechanics are in `mechanics/`, `targeters/`, `conditions/`, `triggers/`, `aitargets/`, `aigoals/`, `consumeeffects/` and `auracomponents/`, a list per plugin (`mechanics/MyPlugin.json`). Enums are in `mythic/`, for every Minecraft version, or in `versions/<version>/`, for that Minecraft version alone, as are the sounds of `versions/<version>/minecraft/sound.json`. An enum's name is that of its file.
- `mythic/conditionaction.json` adds condition actions.
- A schema, at `schemas/<name>.json`, holds the options of a file type, or of a section, as MythicScribe's own schemas do. At the path of a built-in schema, such as `schemas/mob.json`, it merges into it by option: its options are offered beside the built-in ones, and one at the key of a built-in option replaces the whole option, so copy the built-in option's fields and change what you need. An option at the key of a built-in option's alias is an option of its own, and the built-in option loses that alias. `"template": true` makes an option name the templates of the Node, and `"triggers"` the trigger types its mechanic lines run on, which the triggers that `implements` them offer.
- `meta/filetypes.json` holds file types by key, each replacing the whole built-in one of its key: `folder`, `file` or `identifiers` say where its files are, `schema` the path of its schema below `schemas/`. With `"nodes": true` the top-level keys of its files are Nodes, which Links, Go to Definition, the Checks and the node graph know, and `builtInNames` names the enum of the names that no file has to define. The files of a new kind of Node are read when the datasets load, without a restart.
- A composed enum, at `composed/<name>.json`, is made of parts, such as `{ "source": "nodes", "fileType": "mywidget" }` for the Nodes of a file type, or `{ "source": "values", "values": ["A", "B"] }`. At the path of a built-in one, such as `composed/item.json`, its parts come after the built-in ones; at the name of an enum that is not composed, it is left out.
- Placeholders are in `placeholders/`, by their names, a file per plugin (`placeholders/MyPlugin.json`), and meta keywords in the list of `placeholders/metakeywords.json`. A meta keyword follows the placeholders whose `returnType` is its `originType`, or every one with `ALL`. The placeholders of a plugin turned off in `MythicScribe.enabledPlugins` are hidden, built-in ones too: the file's name is the plugin's, written as the setting writes it (`MythicMobs`).
- `meta/minecraftversions.json` and `meta/plugins.json` are left out, and so are `meta/keyaliases.json` and `meta/triggertypes.json`, which nothing reads. The logs say so, and the rest of the file loads.
- In `MythicScribe.customDatasets`, the entry of such a file, or of a bundle, needs no `elementType`: `{ "source": "File", "pathOrUrl": "C:/datasets/mine.json" }`. A list is read as a bundle, an object with `shape` as a custom dataset.
- Name such a file `<name>.mythicdatasets.json`, and a bundle `<name>.mythicbundle.json`, and VS Code warns of mistakes as you write them: each dataset has the fields of MythicScribe's own data, where an empty value (`""`, `null`, `[]`) is fine. The warnings change nothing the extension loads: it reads what it can, and the logs say what it left out.

A file of the old format holds one dataset, and its entry names its `elementType`:

```json
{
  "version": 2,
  "data": [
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
  ]
}
```

- A mechanic needs `name` and `class`, and each attribute needs `name`.
- `type` is `boolean`, `string`, `integer`, `float`, `vector`, `rgb`, `enum`, `list`, `section`, `map` or `tuple`.
- `enum` and `of` hold the name of an enum, in lower case. `of` can also be a built-in type, such as `boolean`. `values` lists the values instead. It can hold ranges, where `decimals` sets how many decimals each number is written with.
- `codeType` is optional: the Java class, which hovers show in place of the type.
- For an enum, `data` is an object: `{ "VALUE": { "description": "What it is" } }`.
- A bundle is a list of other datasets. It has no version of its own.

Files of the old format without a `version` are read in the oldest format, so datasets you already have still work.

A custom dataset wins over a built-in one: a mechanic with the name of a built-in one replaces it, and an enum with the name of a built-in one adds its values to it, replacing those they share. A placeholder with the name of a built-in one replaces it, whatever its plugin, and a built-in placeholder that has that name as an alias loses it. A meta keyword replaces the built-in one of its keyword. At a path of its own, a dataset is added. A dataset that cannot be read is left out, and its error goes to the logs. A dataset online, and each online file of a bundle, keeps the last copy that could be read: when the link cannot be reached, or answers with an error or a broken file, that copy is used, and the logs say so. A copy that no window has used for 30 days is deleted.

Earlier versions of MythicScribe cannot read files with a `version`.


# Known Issues

* When using the formatter, yaml comments put in awkward places may be misplaced.


# Dev Builds

You can download Dev Builds from the [Github Repository](https://github.com/MythicScribe/MythicScribe) in the following ways
- The latest dev build is available on the [Dev Build Release](https://github.com/MythicScribe/MythicScribe/releases/tag/dev), always updated to the latest commit on `master`.
- A build is generated as an artifact and made public for each commit, for a duration of 90 days. You can download it from the commit's associated [Action](https://github.com/MythicScribe/MythicScribe/actions/workflows/commit-build-artifact.yml)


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