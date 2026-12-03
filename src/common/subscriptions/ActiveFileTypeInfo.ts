import { fileTypes } from '@common/fileTypes';

/** Whether the active file is of each type, or of the plugins at all (`enabled`). */
export const ActiveFileTypeInfo: Record<string, boolean> = Object.fromEntries(
    ['enabled', ...Object.keys(fileTypes)].map((type) => [type, false])
);
