import { Attribute } from './Attribute';

export interface Mechanic {
    plugin: string;
    class: string;
    extends?: string;
    implements?: string[];
    name: string[];
    description: string | null;
    link: string;
    attributes: Attribute[];
    author?: string;
}
