import type { AndroidApplication } from '../../android-application.entity';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import type { AndroidAppRuntimeSnapshotsRepository } from '../../persistence/android-app-runtime-snapshots.repository';
import type { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { viewerActivityRuntimeKey } from '../../persistence/android-runtime-identity';
import type { AndroidAppsStatusService } from './android-apps-status.service';
import { AndroidAppsStateWriter } from './android-apps-state-writer.service';

describe('AndroidAppsStateWriter', () => {
  const applications = {
    updateReconciledRuntime: jest.fn(),
    findOwnedViewerActivityRuntime: jest.fn(),
    updateViewerActivity: jest.fn(),
    updateRuntimePreparation: jest.fn(),
    updateApkPackageName: jest.fn(),
    updateNetworkPolicyState: jest.fn(),
    updateViewerNetworkPolicyState: jest.fn(),
    updateEgressRoute: jest.fn(),
    updateNetworkPolicyConfiguration: jest.fn(),
  };
  const publish = jest.fn();
  const snapshots = { deleteIfStale: jest.fn() };
  const writer = new AndroidAppsStateWriter(
    applications as unknown as AndroidApplicationsRepository,
    {} as AndroidAppsStatusService,
    snapshots as unknown as AndroidAppRuntimeSnapshotsRepository,
    { publish },
  );
  const running = {
    id: 'app-1',
    ownerUserId: 'owner',
    status: AndroidApplicationStatus.Running,
    containerId: 'container-1',
    lastStartedAt: new Date('2026-12-01T00:00:00Z'),
    lastScrcpyActivityAt: null,
  } as AndroidApplication;

  beforeEach(() => jest.resetAllMocks());

  describe('saveReconciledRuntime', () => {
    it('reports a lost race and leaves snapshots alone', async () => {
      applications.updateReconciledRuntime.mockResolvedValue({ affected: 0 });
      const next = { ...running, status: AndroidApplicationStatus.Stopped };

      await expect(writer.saveReconciledRuntime(running, next)).resolves.toBe(
        false,
      );
      expect(applications.updateReconciledRuntime).toHaveBeenCalledWith(
        running,
        next,
      );
      expect(snapshots.deleteIfStale).not.toHaveBeenCalled();
    });

    it.each([
      ['stopped', { status: AndroidApplicationStatus.Stopped }],
      ['replaced', { containerId: 'container-2' }],
    ])(
      'drops stale snapshots when the running runtime was %s',
      async (_label, patch) => {
        applications.updateReconciledRuntime.mockResolvedValue({ affected: 1 });

        await expect(
          writer.saveReconciledRuntime(running, { ...running, ...patch }),
        ).resolves.toBe(true);
        expect(snapshots.deleteIfStale).toHaveBeenCalledWith('app-1');
      },
    );

    it('keeps snapshots while the same runtime keeps running', async () => {
      applications.updateReconciledRuntime.mockResolvedValue({ affected: 1 });

      await expect(
        writer.saveReconciledRuntime(running, { ...running }),
      ).resolves.toBe(true);
      expect(snapshots.deleteIfStale).not.toHaveBeenCalled();
    });
  });

  describe('announcements', () => {
    const applied = {
      networkPolicyStatus: 'applied',
      networkPolicyMessage: 'Policy applied.',
    };
    const guarded = { ...running, ...applied } as AndroidApplication;
    const writes: Array<
      [string, keyof typeof applications, () => Promise<unknown>]
    > = [
      [
        'runtime preparation',
        'updateRuntimePreparation',
        () => writer.saveFields(running, 'containerId'),
      ],
      [
        'reconciled state',
        'updateReconciledRuntime',
        () => writer.saveReconciledRuntime(running, { ...running }),
      ],
      [
        'egress route',
        'updateEgressRoute',
        () => writer.saveEgressRoute(running, 'gateway'),
      ],
      [
        'policy configuration',
        'updateNetworkPolicyConfiguration',
        () =>
          writer.saveNetworkPolicyConfiguration(running, {
            networkPolicyEnabled: true,
          }),
      ],
      [
        'new viewer policy result',
        'updateViewerNetworkPolicyState',
        () =>
          writer.recordViewerNetworkPolicy(guarded, {
            status: 'error',
            message: 'Firewall unavailable',
          }),
      ],
    ];

    it.each(writes)(
      'tells the owner of a saved %s, and nobody when the guard refused it',
      async (_label, update, write) => {
        applications[update].mockResolvedValue({ affected: 0 });
        await write().catch(() => undefined);
        expect(publish).not.toHaveBeenCalled();

        applications[update].mockResolvedValue({ affected: 1 });
        await write();
        expect(publish.mock.calls).toEqual([
          ['devices', { ownerUserId: 'owner' }],
        ]);
      },
    );

    it('tells the owner of a new package name', async () => {
      await writer.setApkPackageName(running, 'com.example');
      expect(publish.mock.calls).toEqual([
        ['devices', { ownerUserId: 'owner' }],
      ]);
    });

    it('stays silent when the same policy was applied again', async () => {
      applications.updateViewerNetworkPolicyState.mockResolvedValue({
        affected: 1,
      });
      await expect(
        writer.recordViewerNetworkPolicy(guarded, {
          status: applied.networkPolicyStatus,
          message: applied.networkPolicyMessage,
        }),
      ).resolves.toBe(true);
      const again = { ...applied, networkPolicyAppliedAt: new Date() };
      await writer.setNetworkPolicyState(guarded, again);
      expect(applications.updateNetworkPolicyState).toHaveBeenCalledWith(
        'app-1',
        again,
      );
      expect(publish).not.toHaveBeenCalled();

      await writer.setNetworkPolicyState(guarded, {
        ...again,
        lastStartedAt: new Date(),
      });
      expect(publish).toHaveBeenCalledTimes(1);
    });
  });

  describe('recordOwnedViewerActivity', () => {
    const runtimeKey = viewerActivityRuntimeKey(running);

    it('requires ownership', async () => {
      applications.findOwnedViewerActivityRuntime.mockResolvedValue(null);

      await expect(
        writer.recordOwnedViewerActivity('app-1', 'other', runtimeKey),
      ).rejects.toMatchObject({ status: 403 });
      expect(applications.updateViewerActivity).not.toHaveBeenCalled();
    });

    it.each([
      ['a stopped runtime', { status: AndroidApplicationStatus.Stopped }],
      ['a missing container', { containerId: null }],
      ['a replaced runtime', { containerId: 'container-2' }],
    ])('rejects %s without writing', async (_label, patch) => {
      applications.findOwnedViewerActivityRuntime.mockResolvedValue({
        ...running,
        ...patch,
      });

      await expect(
        writer.recordOwnedViewerActivity('app-1', 'owner', runtimeKey),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'application_state_changed' },
      });
      expect(applications.updateViewerActivity).not.toHaveBeenCalled();
    });

    it('writes activity bound to the verified runtime and owner', async () => {
      applications.findOwnedViewerActivityRuntime.mockResolvedValue(running);
      applications.updateViewerActivity.mockResolvedValue({ affected: 1 });

      const observedAt = await writer.recordOwnedViewerActivity(
        'app-1',
        'owner',
        runtimeKey,
      );

      expect(observedAt).toBeInstanceOf(Date);
      expect(applications.updateViewerActivity).toHaveBeenCalledWith(
        running,
        observedAt,
        'owner',
      );
      expect(publish).not.toHaveBeenCalled();
    });

    it('returns the concurrent heartbeat time when the guarded write loses', async () => {
      const later = new Date('2026-12-11T00:00:00Z');
      applications.findOwnedViewerActivityRuntime
        .mockResolvedValueOnce(running)
        .mockResolvedValueOnce({ ...running, lastScrcpyActivityAt: later });
      applications.updateViewerActivity.mockResolvedValue({ affected: 0 });

      await expect(
        writer.recordOwnedViewerActivity('app-1', 'owner', runtimeKey),
      ).resolves.toBe(later);
    });

    it('rejects when the runtime changed during the write', async () => {
      applications.findOwnedViewerActivityRuntime
        .mockResolvedValueOnce(running)
        .mockResolvedValueOnce({ ...running, containerId: 'container-2' });
      applications.updateViewerActivity.mockResolvedValue({ affected: 0 });

      await expect(
        writer.recordOwnedViewerActivity('app-1', 'owner', runtimeKey),
      ).rejects.toMatchObject({ status: 409 });
    });
  });
});
