import { CsvSchemaElement } from '@common/objectInfos';

import { SchemaTypeHandler } from '../types/SchemaTypeHandler';
import { generateEnumCompletions } from '../helpers';
import { DefaultHandler } from './DefaultHandler';

/** Several values on one line: completes the one after the last comma. */
export const CsvHandler: SchemaTypeHandler = {
    provideValueCompletion: (element: CsvSchemaElement, context) => {
        const items = element.dataset
            ? generateEnumCompletions(element.dataset, context)
            : DefaultHandler.provideValueCompletion(element, context);
        const { document, position, textExtractor } = context;
        if (!items || !document || !position || !textExtractor) {
            return items;
        }
        const before = document.lineAt(position.line).text.substring(0, position.character);
        const written = textExtractor(before)
            .split(',')
            .slice(0, -1)
            .map((value) => value.trim().toLowerCase());
        return items.filter(({ label }) => {
            const value = typeof label === 'string' ? label : label.label;
            return !written.includes(value.toLowerCase());
        });
    },
    provideStructureCompletion: DefaultHandler.provideStructureCompletion,
};
