import { Attribute } from './Attribute';

export interface Mechanic {
    plugin: string;
    class: string;
    extends?: string;
    implements?: string[];
    name: string[];
    /** The Enum whose values are names of the Mechanic too. */
    names?: string;
    description: string | null;
    link: string;
    attributes: Attribute[];
    author?: string;
}
