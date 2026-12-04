# MythicScribe

MythicScribe is a VS Code extension that helps people write the config files of MythicMobs and its sister plugins.

## Language

**File type**:
The kind of config file a document is, such as mob or metaskill. A document has at most one, set by the first folder or file name after the MythicMobs folder nearest the file that matches a type.
_Avoid_: document type, schema type

**Node**:
One named entry in a config file, such as a mob or a metaskill. Two files can each define a Node with the same name.
_Avoid_: entry, object

**Link**:
A place in a config file that names a **Node**, whether or not a file defines it.
_Avoid_: edge, reference

**Mechanic line**:
One entry of a list such as `Skills` or `Conditions`, like `- damage{amount=1} @Self ~onTimer ?incombat`. It may span several rows. The key above it decides the **Object type** of its first word.
_Avoid_: skill line

**Object type**:
What a name on a **Mechanic line** is: a mechanic, targeter (`@`), trigger (`~`), condition, inline condition (`?`), AI goal, AI target, consume effect or aura component.
_Avoid_: registry, mechanic type

**Built-in name**:
A name that a plugin or Minecraft already knows, so no **Node** has to define it. A Built-in name of a reagent or an enchantment is a **Link** only while a file defines the **Node**.
_Avoid_: vanilla name, hardcoded name
