// The build scripts read this file too, so it uses nothing of VS Code.
import fileTypesJson from '../../data-v2/meta/filetypes.json';

/** A type of config file. Follows `dataset_contract.py` of MythicChecker. */
export interface FileType {
    /** What the settings call it. */
    title: string;
    plugin: string;
    /** The folder of a pack whose files are of this type. */
    folder?: string;
    /** The one file of a pack that is of this type. */
    file?: string;
    /** What comes before the extension of a file in the folder `Files`: `x.mob.yml`. */
    identifiers?: string[];
    schema?: string;
    /** Top-level keys whose own keys are entries -> the Schema of those. */
    sections?: Record<string, string>;
    /** The Schema is that of the file, not of each of its top-level keys. */
    wholeFile?: boolean;
}

export const fileTypes: Record<string, FileType> = fileTypesJson;

const SEPARATOR = '[\\\\\\/]';
const EXTENSION = '\\.(yaml|yml|txt)$';

/** The regex that the path of a file of this type matches. */
export function getFileRegex({ folder, file, identifiers }: FileType): string {
    const places: string[] = [];
    if (folder) {
        places.push(SEPARATOR + anyCase(folder) + SEPARATOR);
    }
    if (file) {
        const path = file.replace(/\.\w+$/, '').replaceAll('/', SEPARATOR);
        places.push(SEPARATOR + path + EXTENSION);
    }
    if (identifiers) {
        places.push(
            `${SEPARATOR}[Ff]iles${SEPARATOR}.*\\.(${identifiers.map(ignoreCase).join('|')})${EXTENSION}`
        );
    }
    return places.join('|');
}

/** A name in any case. */
function ignoreCase(name: string): string {
    return name.replace(/[a-z]/gi, (letter) => `[${letter.toUpperCase()}${letter.toLowerCase()}]`);
}

/** A name whose words can start with a capital or not, such as `[Dd]rop[Tt]ables`. */
function anyCase(name: string): string {
    return name.replace(
        /^[a-z]|[A-Z]/g,
        (letter) => `[${letter.toUpperCase()}${letter.toLowerCase()}]`
    );
}
