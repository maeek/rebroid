import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ExternalDeviceConnection } from '@rebroid/core/android/android-device';
import type { ExternalAdbBrokerClient } from './external-adb-broker.client';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import type { ExternalDeviceAttempts } from './external-device-attempts.service';
import { ExternalDeviceOperationLock } from './external-device-operation-lock';
import type { ExternalDevicePolicyService } from './external-device-policy.service';
import type { ExternalDevicesRepository } from './external-devices.repository';
import { ExternalDevicesSweeper } from './external-devices-sweeper.service';

const device = (
  id: string,
  connection: Partial<ExternalDeviceConnection> = {},
  patch: Partial<ExternalAndroidDevice> = {},
) =>
  ({
    id,
    attemptId: `attempt-${id}`,
    lastActivityAt: null,
    maxSessionSeconds: null,
    connection: {
      attemptId: `attempt-${id}`,
      attachmentId: null,
      state: 'connecting',
      failure: null,
      observedAt: null,
      ...connection,
    },
    ...patch,
  }) as ExternalAndroidDevice;

describe('ExternalDevicesSweeper', () => {
  const devices = {
    findActive: vi.fn(),
    findById: vi.fn(),
    updateAttempt: vi.fn(),
  };
  const broker = { listViewers: vi.fn() };
  const policy = { isEnabled: vi.fn() };
  const attempts = { invalidate: vi.fn(), observe: vi.fn() };
  const features = { isEnabled: vi.fn() };
  const settings = { getSettings: vi.fn() };
  let lock: ExternalDeviceOperationLock;
  let sweeper: ExternalDevicesSweeper;

  const stored = (...rows: ExternalAndroidDevice[]) => {
    devices.findActive.mockResolvedValue(rows);
    devices.findById.mockImplementation(async (id: string) =>
      rows.find((row) => row.id === id),
    );
  };

  beforeEach(() => {
    vi.resetAllMocks();
    lock = new ExternalDeviceOperationLock();
    sweeper = new ExternalDevicesSweeper(
      devices as unknown as ExternalDevicesRepository,
      broker as unknown as ExternalAdbBrokerClient,
      policy as unknown as ExternalDevicePolicyService,
      attempts as unknown as ExternalDeviceAttempts,
      lock,
      features as never,
      settings as never,
    );
    policy.isEnabled.mockReturnValue(true);
    features.isEnabled.mockReturnValue(false);
    settings.getSettings.mockResolvedValue({
      defaultInactivityTimeoutSeconds: 0,
    });
    broker.listViewers.mockResolvedValue({ items: [] });
  });

  it('marks held attempts offline after a restart, bound to each attempt', async () => {
    const held = device('a', { state: 'ready', attachmentId: 'x' });
    stored(held);

    await sweeper.onModuleInit();

    expect(devices.updateAttempt).toHaveBeenCalledWith(held, 'attempt-a', {
      connection: expect.objectContaining({
        state: 'offline',
        failure: 'verification_required',
        attachmentId: null,
      }),
    });
  });

  it('retires every attempt while the feature is off', async () => {
    const held = device('a');
    stored(held);
    policy.isEnabled.mockReturnValue(false);

    await sweeper.synchronize();

    expect(attempts.invalidate).toHaveBeenCalledWith(
      held,
      'verification_required',
    );
    expect(attempts.observe).not.toHaveBeenCalled();
  });

  it('observes live attempts and invalidates offline ones', async () => {
    const live = device('a');
    const offline = device('b', { state: 'offline' });
    stored(live, offline);

    await sweeper.synchronize();

    expect(attempts.observe).toHaveBeenCalledWith(live);
    expect(attempts.invalidate).toHaveBeenCalledWith(offline);
    // No limit applies, so viewer activity is not read.
    expect(broker.listViewers).not.toHaveBeenCalled();
  });

  it('expires ready attachments idle past the inactivity limit, counting viewer activity', async () => {
    const now = Date.now();
    const idle = device(
      'a',
      { state: 'ready', attachmentId: 'idle' },
      { lastActivityAt: new Date(now - 120_000) },
    );
    const watched = device(
      'b',
      { state: 'ready', attachmentId: 'watched' },
      { lastActivityAt: new Date(now - 120_000) },
    );
    stored(idle, watched);
    settings.getSettings.mockResolvedValue({
      defaultInactivityTimeoutSeconds: 60,
    });
    broker.listViewers.mockResolvedValue({
      items: [
        { runtimeId: 'watched', lastActivityAt: new Date(now).toISOString() },
      ],
    });

    await sweeper.synchronize();

    expect(attempts.invalidate).toHaveBeenCalledWith(idle, 'attempt_expired');
    expect(attempts.observe).toHaveBeenCalledWith(watched);
  });

  it('applies the session limit only while resource quotas are enforced', async () => {
    const limited = device(
      'a',
      { state: 'ready', attachmentId: 'x' },
      {
        lastActivityAt: new Date(Date.now() - 20_000),
        maxSessionSeconds: 10,
      },
    );
    stored(limited);

    await sweeper.synchronize();
    expect(attempts.observe).toHaveBeenCalledWith(limited);

    features.isEnabled.mockReturnValue(true);
    await sweeper.synchronize();
    expect(attempts.invalidate).toHaveBeenCalledWith(
      limited,
      'attempt_expired',
    );
  });

  it('skips a device another operation holds', async () => {
    stored(device('a'));
    let release!: () => void;
    const held = lock.run(
      'a',
      () => new Promise<void>((resolve) => (release = resolve)),
    );

    await sweeper.synchronize();

    expect(devices.findById).not.toHaveBeenCalled();
    release();
    await held;
  });
});
