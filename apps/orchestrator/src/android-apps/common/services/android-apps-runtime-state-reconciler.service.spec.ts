import { AndroidApplication } from '../../android-application.entity';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import type { ApplicationFailureOperation } from '../../contracts/application-failure';
import { applicationFailure } from '../utils/application-failure';
import { AndroidAppsProvisioningTrackerService } from './android-apps-provisioning-tracker.service';
import { AndroidAppsRuntimeStateReconciler } from './android-apps-runtime-state-reconciler.service';
import { AndroidAppsStatusService } from './android-apps-status.service';

const failedApp = (operation: ApplicationFailureOperation) =>
  Object.assign(new AndroidApplication(), {
    id: 'app-1',
    containerId: 'container-1',
    containerImage: 'redroid/redroid:latest',
    status: AndroidApplicationStatus.Error,
    lifecycleStage: AndroidApplicationLifecycleStage.Error,
    statusMessage: 'Failed.',
    failure: applicationFailure('operation_timed_out', operation, 'failed'),
  });

describe('AndroidAppsRuntimeStateReconciler', () => {
  const reconcile = (app: AndroidApplication) =>
    new AndroidAppsRuntimeStateReconciler(
      { getOrThrow: () => 60 } as never,
      { observe: async () => ({ exists: true, running: true }) } as never,
      { remove: jest.fn() } as never,
      new AndroidAppsStatusService(),
      {} as never,
      { saveReconciledRuntime: async () => true } as never,
      new AndroidAppsProvisioningTrackerService(),
    ).reconcileOne(app);

  it.each(['provision', 'start', 'recreate'] as const)(
    'keeps a running container from a failed %s in Error',
    async (operation) => {
      await expect(reconcile(failedApp(operation))).resolves.toMatchObject({
        status: AndroidApplicationStatus.Error,
        failure: { operation },
      });
    },
  );

  it('recovers a running container after a later runtime failure', async () => {
    await expect(reconcile(failedApp('runtime'))).resolves.toMatchObject({
      status: AndroidApplicationStatus.Running,
      failure: null,
    });
  });

  it.each([
    ['a failed start', 'start', AndroidApplicationStatus.Error],
    ['a runtime failure', 'runtime', AndroidApplicationStatus.Running],
  ] as const)(
    'after a stale Stop of %s, still-running Android becomes %s',
    async (_kind, operation, status) => {
      const app = Object.assign(failedApp(operation), {
        status: AndroidApplicationStatus.Stopped,
        lifecycleStage: AndroidApplicationLifecycleStage.Stopping,
        updatedAt: new Date(Date.now() - 120_000),
      });
      await expect(reconcile(app)).resolves.toMatchObject({ status });
    },
  );
});
