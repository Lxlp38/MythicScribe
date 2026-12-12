# MythicScribe

MythicScribe is a VS Code extension that helps people write the config files of MythicMobs and its sister plugins.

## Language

**File type**:
The kind of config file a document is, such as mob or metaskill. A document has at most one, set by the first folder or file name after the MythicMobs folder nearest the file that matches a type. A type whose plugin `MythicScribe.enabledPlugins` turns off still takes the files it matches, which then have none.
_Avoid_: document type, schema type

**Node**:
One named entry in a config file, such as a mob or a metaskill. Its kind is the **File type** of the file that defines it; some File types, such as the plugins' own config files, hold no Nodes. Two files can each define a Node with the same name.
_Avoid_: entry, object

**Option**:
A key that a section of a config file can hold, such as `Health` in a mob, together with what can be written under it.
_Avoid_: setting, field

**Alias**:
Another name that the plugin reads as the same **Option**, placeholder or mechanic attribute, with the same meaning and the same values. An Alias of an **Option** sits in the same section as it, and a key of another shape or in another section is a different **Option**.
_Avoid_: synonym, alternate key

**Link**:
A place in a config file that names a **Node**, whether or not a file defines it.
_Avoid_: edge, reference

**Finding**:
A problem that MythicScribe reports in a config file, such as a **Link** that names no **Node** or a template defined twice.
_Avoid_: diagnostic, problem, warning

**Check**:
A kind of **Finding** that MythicScribe looks for, such as a template defined twice. The user can turn each Check off as a whole.
_Avoid_: rule, lint, diagnostic code

**Mark**:
Something that MythicScribe shows at a row of a config file that is not in its text, such as the accumulated delay or a prompt to play a sound. Colours and **Findings** are not Marks.
_Avoid_: decoration, annotation, lens

**Mechanic line**:
One entry of a list such as `Skills` or `Conditions`, like `- damage{amount=1} @Self ~onTimer ?incombat`. It may span several rows. The key above it decides the **Object type** of its first word. Only the Schema of a **File type** says which keys hold Mechanic lines: a file with no File type has none.
_Avoid_: skill line

**Object type**:
What a name on a **Mechanic line** is: a mechanic, targeter (`@`), trigger (`~`), condition, inline condition (`?`), AI goal, AI target, consume effect or aura component.
_Avoid_: registry, mechanic type

**Lambda Mechanic**:
A mechanic that a metaskill defines itself, through an `@mechanic` tag in the comment that describes it, so that the extension treats it like a mechanic of a **Dataset**, with completions and hovers. MythicMobs itself only runs it as `skill:Name`. It lasts as long as the file that defines it.
_Avoid_: custom mechanic, comment mechanic

**Dataset**:
Data that the extension reads about the names that a plugin or Minecraft knows, such as the mechanics of one **Object type** or the values of an enum. A built-in one comes from MythicChecker; one in a **Custom dataset** comes from the user.
_Avoid_: data file

**Composed Enum**:
An enum whose values the extension gathers from the user's files and the other **Datasets**, such as the spells (the metaskills that are spells) or the items (the Mythic items and the materials). A **Dataset** says what goes into it; the values change as the files do.
_Avoid_: scripted enum, special enum

**Custom dataset**:
A file or URL that the user adds, which holds one or more **Datasets** in the **Dataset shape**. Where it and a built-in **Dataset** at the same place both define a name or value, its own is used.
_Avoid_: user dataset, link (a **Link** is a place in a config file)

**Bundle**:
A **Custom dataset** that lists other **Custom datasets**, so that one file or URL adds them all. The files it lists are found from its own folder or URL.
_Avoid_: pack, collection

**Dataset catalog**:
The public list of **Custom datasets** and **Bundles** that others publish and host, which the extension offers to add. An entry is reviewed when it is added; its data can change afterwards.
_Avoid_: registry, marketplace, community datasets

**Dataset shape**:
The fields and types that each kind of built-in **Dataset** may have. MythicChecker decides it, and each shape has a number; a new shape gets a new **Published datasets** file.
_Avoid_: schema (a Schema is a kind of Dataset), contract

**Published datasets**:
The one file that holds every built-in **Dataset**, with the number of its **Dataset shape** and a build number, higher in each newer one. MythicChecker publishes it. A version of the extension reads one shape only, from its **Bundled copy** or its **Downloaded copy**.
_Avoid_: atlas, bundle (a kind of **Custom dataset**)

**Bundled copy**:
The **Published datasets** that ship inside the extension.
_Avoid_: local data

**Downloaded copy**:
The **Published datasets** that the extension downloaded after it was installed, kept until a newer one replaces it.
_Avoid_: EDCS, cloned storage, GitHub data

**Built-in name**:
A name that a plugin or Minecraft already knows, so no **Node** has to define it. A Built-in name is a **Link** only while a file defines the **Node**.
_Avoid_: vanilla name, hardcoded name

**Shared name**:
A name that two enabled plugins both give to something of the same **Object type**, so a **Mechanic line** that uses it could mean either. A **Custom dataset** that uses the name makes it its own.
_Avoid_: collision, duplicate name
