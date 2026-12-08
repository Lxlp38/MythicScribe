// The build scripts read this file too, so it uses nothing of VS Code.
import type { FileType } from './datasets/types/generated';

/** A type of config file, generated from `datasets-v3.shape.json`, the Dataset shape. */
export type { FileType };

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
