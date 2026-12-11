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
  };
  const snapshots = { deleteIfStale: jest.fn() };
  const writer = new AndroidAppsStateWriter(
    applications as unknown as AndroidApplicationsRepository,
    {} as AndroidAppsStatusService,
    snapshots as unknown as AndroidAppRuntimeSnapshotsRepository,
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
