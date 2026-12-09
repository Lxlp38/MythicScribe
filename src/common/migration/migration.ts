import * as vscode from 'vscode';

import type { Check, CheckLevel } from '../../core/packageData';
import { getLogger } from '../providers/loggerProvider';

export async function migrateConfiguration(
    oldKey: string,
    newkey: string,
    newProperty: string,
    scope: vscode.ConfigurationTarget
) {
    const config = vscode.workspace.getConfiguration('MythicScribe');
    const inspected = config.inspect(oldKey);

    if (!inspected) {
        return;
    }
    const inspectTarget =
        scope === vscode.ConfigurationTarget.Global ? 'globalValue' : 'workspaceValue';
    await updateScope(inspected[inspectTarget], scope);

    async function updateScope(value: unknown, target: vscode.ConfigurationTarget) {
        if (value !== undefined) {
            const fileRegex: { [key: string]: unknown } = config.get(newkey) || {};

            fileRegex[newProperty] = value;

            await config.update(newkey, fileRegex, target);
            await config.update(oldKey, undefined, target);

            getLogger().info(`Migrated ${oldKey} to ${newkey}`);
        }
    }
}

export async function changeCustomDatasetsSource(
    key: string = 'customDatasets',
    old: RegExp | string,
    replacement: string
) {
    const config = vscode.workspace.getConfiguration('MythicScribe');
    const inspected = config.inspect(key);

    if (!inspected) {
        return;
    }

    await updateScope(inspected.globalValue, vscode.ConfigurationTarget.Global);
    await updateScope(inspected.workspaceValue, vscode.ConfigurationTarget.Workspace);

    async function updateScope(value: unknown, target: vscode.ConfigurationTarget) {
        if (Array.isArray(value)) {
            const updatedValue = value.map((entry) => {
                if (entry && typeof entry === 'object' && 'source' in entry) {
                    return { ...entry, source: (entry.source as string).replace(old, replacement) };
                }
                return entry;
            });

            await config.update(key, updatedValue, target);
        }
    }
}

/** The Checks that `diagnosticsPolicy.enabled` turned on, before each Check had a level. */
const checksOfDiagnosticsPolicy: Check[] = [
    'duplicate-template',
    'duplicate-entry',
    'missing-node',
];

/**
 * Replaces `diagnosticsPolicy` in a scope that sets it: `enabled: true` sets the Checks it turned
 * on to `"warning"`, unless `checks` already gives them a level there. Then `diagnosticsPolicy`
 * goes. Since 1.7.0 it was `{ enabled: false }` by default.
 */
export async function migrateDiagnosticsPolicy(scope: vscode.ConfigurationTarget) {
    const config = vscode.workspace.getConfiguration('MythicScribe');
    const valueIn = scope === vscode.ConfigurationTarget.Global ? 'globalValue' : 'workspaceValue';
    const policy = config.inspect<{ enabled?: unknown }>('diagnosticsPolicy')?.[valueIn];
    if (policy === undefined) {
        return;
    }
    if (policy?.enabled === true) {
        const checks = config.inspect<Partial<Record<Check, CheckLevel>>>('checks')?.[valueIn];
        const atWarning = checksOfDiagnosticsPolicy.map((check) => [check, 'warning']);
        await config.update('checks', { ...Object.fromEntries(atWarning), ...checks }, scope);
    }
    await config.update('diagnosticsPolicy', undefined, scope);
    getLogger().info('Migrated diagnosticsPolicy to checks');
}

export async function doVersionSpecificMigrations(scope: vscode.ConfigurationTarget) {
    getLogger().debug('Running version specific migrations for', scope.toString());
    await migrateDiagnosticsPolicy(scope);
    // await Promise.all([
    //     migrateConfiguration('regexForMythicmobsFile', 'fileRegex', 'MythicMobs', scope),
    //     migrateConfiguration('regexForMobFile', 'fileRegex', 'Mob', scope),
    //     migrateConfiguration('regexForItemFile', 'fileRegex', 'Item', scope),
    //     migrateConfiguration('regexForMetaskillFile', 'fileRegex', 'Metaskill', scope),
    // ]);
}
