import { getFileSchema } from '@common/datasets/schemaDatasets';
import { fileTypes } from '@common/fileTypes';
import { Schema, registryKey } from '@common/objectInfos';
import { checkMythicMobsFile, checkFileEnabled } from '@common/providers/configProvider';
import * as vscode from 'vscode';

export interface FileTypeInfo {
    schema?: Schema;
    key: string;
    /** The registry of its nodes, if its files are scanned for them. */
    registry?: registryKey;
    configKey: string;
}

export const FileTypeInfoMap: Record<string, FileTypeInfo> = Object.fromEntries(
    Object.entries(fileTypes).map(([key, { title }]) => [
        key,
        {
            schema: getFileSchema(key),
            key,
            registry: (registryKey as readonly string[]).includes(key)
                ? (key as registryKey)
                : undefined,
            configKey: title,
        },
    ])
);

export function checkFileType(uri: vscode.Uri): FileTypeInfo | undefined {
    if (!checkMythicMobsFile(uri)) {
        return undefined;
    }
    return Object.values(FileTypeInfoMap).find(({ configKey }) => checkFileEnabled(uri, configKey));
}
