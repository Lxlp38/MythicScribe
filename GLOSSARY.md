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

**Built-in name**:
A name that a plugin or Minecraft already knows, so no **Node** has to define it.
_Avoid_: vanilla name, hardcoded name
