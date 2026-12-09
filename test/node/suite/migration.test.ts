import * as assert from 'assert';

import * as vscode from 'vscode';
import * as sinon from 'sinon';

import {
    migrateConfiguration,
    changeCustomDatasetsSource,
    migrateDiagnosticsPolicy,
} from '../../../src/common/migration/migration';

suite('Config Migration', () => {
    let getConfigurationStub: sinon.SinonStub;
    let inspectStub: sinon.SinonStub;
    let updateStub: sinon.SinonStub;

    setup(() => {
        getConfigurationStub = sinon.stub(vscode.workspace, 'getConfiguration').returns({
            inspect: () => ({ key: 'someKey' }),
            get: () => ({}),
            update: () => Promise.resolve(),
            has: function (section): boolean {
                throw new Error('Function not implemented: has(' + section + ')');
            },
        });
        inspectStub = sinon.stub();
        updateStub = sinon.stub();
    });

    teardown(() => {
        sinon.restore();
    });

    suite('migrateConfiguration', () => {
        test('should not proceed if inspected is undefined', async () => {
            inspectStub.returns(undefined);
            getConfigurationStub.returns({ inspect: inspectStub });

            await migrateConfiguration(
                'oldKey',
                'newKey',
                'newProperty',
                vscode.ConfigurationTarget.Global
            );

            assert.strictEqual(updateStub.called, false);
        });

        test('should update global and workspace configurations', async () => {
            const inspected = {
                globalValue: 'globalValue',
                workspaceValue: 'workspaceValue',
            };
            inspectStub.returns(inspected);
            getConfigurationStub.returns({
                inspect: inspectStub,
                get: () => ({}),
                update: updateStub,
            });

            await migrateConfiguration(
                'oldKey',
                'newKey',
                'newProperty',
                vscode.ConfigurationTarget.Global
            );
            await migrateConfiguration(
                'oldKey',
                'newKey',
                'newProperty',
                vscode.ConfigurationTarget.Workspace
            );

            assert.strictEqual(updateStub.callCount, 4);
            assert.strictEqual(
                updateStub.calledWith(
                    'newKey',
                    { newProperty: 'globalValue' },
                    vscode.ConfigurationTarget.Global
                ),
                true
            );
            assert.strictEqual(
                updateStub.calledWith('oldKey', undefined, vscode.ConfigurationTarget.Global),
                true
            );
            assert.strictEqual(
                updateStub.calledWith(
                    'newKey',
                    { newProperty: 'workspaceValue' },
                    vscode.ConfigurationTarget.Workspace
                ),
                true
            );
            assert.strictEqual(
                updateStub.calledWith('oldKey', undefined, vscode.ConfigurationTarget.Workspace),
                true
            );
        });

        test('should handle undefined values correctly', async () => {
            const inspected = {
                globalValue: undefined,
                workspaceValue: 'workspaceValue',
            };
            inspectStub.returns(inspected);
            getConfigurationStub.returns({
                inspect: inspectStub,
                get: () => ({}),
                update: updateStub,
            });

            await migrateConfiguration(
                'oldKey2',
                'newKey2',
                'newProperty2',
                vscode.ConfigurationTarget.Global
            );
            await migrateConfiguration(
                'oldKey2',
                'newKey2',
                'newProperty2',
                vscode.ConfigurationTarget.Workspace
            );

            assert.strictEqual(updateStub.callCount, 2);
            assert.strictEqual(
                updateStub.calledWith(
                    'newKey2',
                    { newProperty2: 'workspaceValue' },
                    vscode.ConfigurationTarget.Workspace
                ),
                true
            );
            assert.strictEqual(
                updateStub.calledWith('oldKey2', undefined, vscode.ConfigurationTarget.Workspace),
                true
            );
        });
    });

    suite('changeCustomDatasetsSource', () => {
        test('should not proceed if inspected is undefined', async () => {
            inspectStub.returns(undefined);
            getConfigurationStub.returns({ inspect: inspectStub });

            await changeCustomDatasetsSource('customDatasets', /old/, 'new');

            assert.strictEqual(updateStub.called, false);
        });

        test('should update global and workspace configurations', async () => {
            const inspected = {
                globalValue: [{ source: 'oldValue' }],
                workspaceValue: [{ source: 'oldValue' }],
            };
            inspectStub.returns(inspected);
            getConfigurationStub.returns({
                inspect: inspectStub,
                get: () => ({}),
                update: updateStub,
            });

            await changeCustomDatasetsSource('customDatasets', /oldValue/, 'newValue');

            assert.strictEqual(updateStub.callCount, 2);
            assert.strictEqual(
                updateStub.calledWith(
                    'customDatasets',
                    [{ source: 'newValue' }],
                    vscode.ConfigurationTarget.Global
                ),
                true
            );
            assert.strictEqual(
                updateStub.calledWith(
                    'customDatasets',
                    [{ source: 'newValue' }],
                    vscode.ConfigurationTarget.Workspace
                ),
                true
            );
        });

        test('should handle undefined values correctly', async () => {
            const inspected = {
                globalValue: undefined,
                workspaceValue: [{ source: 'oldValue' }],
            };
            inspectStub.returns(inspected);
            getConfigurationStub.returns({
                inspect: inspectStub,
                get: () => ({}),
                update: updateStub,
            });

            await changeCustomDatasetsSource('customDatasets', /oldValue/, 'newValue');

            assert.strictEqual(updateStub.callCount, 1);
            assert.strictEqual(
                updateStub.calledWith(
                    'customDatasets',
                    [{ source: 'newValue' }],
                    vscode.ConfigurationTarget.Workspace
                ),
                true
            );
        });

        test('should not update if value is not an array', async () => {
            const inspected = {
                globalValue: 'notAnArray',
                workspaceValue: 'notAnArray',
            };
            inspectStub.returns(inspected);
            getConfigurationStub.returns({
                inspect: inspectStub,
                get: () => ({}),
                update: updateStub,
            });

            await changeCustomDatasetsSource('customDatasets', /oldValue/, 'newValue');

            assert.strictEqual(updateStub.called, false);
        });
    });

    suite('migrateDiagnosticsPolicy', () => {
        const global = vscode.ConfigurationTarget.Global;
        const workspace = vscode.ConfigurationTarget.Workspace;

        /** Settings whose scopes hold the values given, by key. */
        function givenSettings(
            values: Record<string, { globalValue?: unknown; workspaceValue?: unknown }>
        ) {
            getConfigurationStub.returns({
                inspect: (key: string) => ({ key, ...values[key] }),
                get: () => ({}),
                update: updateStub,
            });
        }

        test('enabled turns the three Checks of today to "warning", in each scope, and removes the old setting', async () => {
            givenSettings({
                diagnosticsPolicy: {
                    globalValue: { enabled: true },
                    workspaceValue: { enabled: true },
                },
                checks: { workspaceValue: { 'missing-node': 'error', 'unknown-name': 'warning' } },
            });

            await migrateDiagnosticsPolicy(global);
            await migrateDiagnosticsPolicy(workspace);

            assert.deepStrictEqual(updateStub.args, [
                [
                    'checks',
                    {
                        'duplicate-template': 'warning',
                        'duplicate-entry': 'warning',
                        'missing-node': 'warning',
                    },
                    global,
                ],
                ['diagnosticsPolicy', undefined, global],
                [
                    'checks',
                    {
                        'duplicate-template': 'warning',
                        'duplicate-entry': 'warning',
                        'missing-node': 'error',
                        'unknown-name': 'warning',
                    },
                    workspace,
                ],
                ['diagnosticsPolicy', undefined, workspace],
            ]);
        });

        test('disabled only removes the old setting', async () => {
            givenSettings({ diagnosticsPolicy: { globalValue: { enabled: false } } });

            await migrateDiagnosticsPolicy(global);

            assert.deepStrictEqual(updateStub.args, [['diagnosticsPolicy', undefined, global]]);
        });

        test('a scope that does not set it is left as it is', async () => {
            givenSettings({ diagnosticsPolicy: { globalValue: { enabled: true } } });

            await migrateDiagnosticsPolicy(workspace);

            assert.strictEqual(updateStub.called, false);
        });
    });
});
