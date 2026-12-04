import { Attribute } from './Attribute';

export interface Enum {
    [key: string]: EnumDatasetValue;
}
export interface EnumDatasetValue {
    description?: string;
    name?: string[];
    attributes?: Attribute[];
    /** What comes after the value, such as the metaskill after `cast`. */
    argument?: Pick<Attribute, 'type' | 'enum' | 'of' | 'values'>;
}
