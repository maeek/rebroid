import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ExternalDeviceConnection } from '@rebroid/core/android/android-device';
import type { ExternalAdbBrokerClient } from './external-adb-broker.client';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import { ExternalDeviceAttempts } from './external-device-attempts.service';
import type { ExternalDevicesRepository } from './external-devices.repository';

const connection = (
  patch: Partial<ExternalDeviceConnection> = {},
): ExternalDeviceConnection => ({
  attemptId: 'attempt-1',
  attachmentId: null,
  state: 'connecting',
  failure: null,
  observedAt: null,
  ...patch,
});

describe('ExternalDeviceAttempts', () => {
  const devices = { updateAttempt: vi.fn() };
  const broker = { inspect: vi.fn(), detach: vi.fn() };
  const metrics = { beginExternalAttachmentOperation: vi.fn() };
  const measure = vi.fn();
  const attempts = new ExternalDeviceAttempts(
    devices as unknown as ExternalDevicesRepository,
    broker as unknown as ExternalAdbBrokerClient,
    metrics as never,
  );
  const device = (patch: Partial<ExternalAndroidDevice> = {}) =>
    ({
      id: 'device-1',
      transport: 'usb',
      attemptId: 'attempt-1',
      connection: connection({
        displaySize: { width: 1080, height: 2400 },
      }),
      ...patch,
    }) as ExternalAndroidDevice;

  beforeEach(() => {
    vi.resetAllMocks();
    devices.updateAttempt.mockResolvedValue(true);
    metrics.beginExternalAttachmentOperation.mockReturnValue(measure);
  });

  describe('record', () => {
    it.each([
      ['another attempt', connection({ attemptId: 'attempt-2' })],
      ['ready without attachment', connection({ state: 'ready' })],
      [
        'an attachment while not ready',
        connection({ attachmentId: 'attachment-1' }),
      ],
    ])('rejects an observation for %s', async (_label, observed) => {
      await expect(attempts.record(device(), observed)).rejects.toMatchObject({
        status: 409,
      });
      expect(devices.updateAttempt).not.toHaveBeenCalled();
    });

    it('rejects when the device has no attempt', async () => {
      await expect(
        attempts.record(device({ attemptId: null }), connection()),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('writes only for the holding attempt and keeps the last display size', async () => {
      const target = device();
      const ready = connection({
        state: 'ready',
        attachmentId: 'attachment-1',
      });

      const recorded = await attempts.record(target, ready);

      expect(devices.updateAttempt).toHaveBeenCalledWith(
        target,
        'attempt-1',
        expect.objectContaining({
          connection: expect.objectContaining({
            state: 'ready',
            displaySize: { width: 1080, height: 2400 },
          }),
          lastActivityAt: expect.any(Date),
        }),
      );
      expect(recorded.connection.attachmentId).toBe('attachment-1');
    });

    it('rejects when a newer attempt took the device meanwhile', async () => {
      devices.updateAttempt.mockResolvedValue(false);
      await expect(
        attempts.record(
          device(),
          connection({ state: 'awaiting_verification' }),
        ),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('invalidates and detaches on an offline observation', async () => {
      const target = device();
      broker.detach.mockResolvedValue(undefined);

      await attempts.record(
        target,
        connection({ state: 'offline', failure: 'transport_unavailable' }),
      );

      expect(broker.detach).toHaveBeenCalledWith('device-1', 'attempt-1');
      expect(devices.updateAttempt).toHaveBeenLastCalledWith(
        target,
        'attempt-1',
        { attemptId: null },
      );
      expect(target).toMatchObject({
        attemptId: null,
        connection: { state: 'offline', failure: 'transport_unavailable' },
      });
    });
  });

  describe('observe', () => {
    it('skips devices without a live attempt', async () => {
      const offline = device({
        connection: connection({ state: 'offline' }),
      });
      await expect(attempts.observe(offline)).resolves.toBe(offline);
      expect(broker.inspect).not.toHaveBeenCalled();
    });

    it('invalidates the attempt when the broker cannot be reached', async () => {
      broker.inspect.mockRejectedValue(new Error('unreachable'));
      broker.detach.mockRejectedValue(new Error('unreachable'));

      const observed = await attempts.observe(device());

      // The attempt stays recorded for the next reconciliation.
      expect(observed).toMatchObject({
        attemptId: 'attempt-1',
        connection: { state: 'offline', failure: 'broker_unavailable' },
      });
      expect(measure).toHaveBeenCalledWith('error');
    });
  });

  describe('detach', () => {
    it('marks the attempt offline before asking the broker and clears it afterwards', async () => {
      const target = device();
      broker.detach.mockImplementation(async () => {
        expect(devices.updateAttempt).toHaveBeenCalledWith(
          target,
          'attempt-1',
          {
            connection: expect.objectContaining({
              state: 'offline',
              failure: 'verification_required',
            }),
          },
        );
      });

      await attempts.detach(target);

      expect(target.attemptId).toBeNull();
      expect(measure).toHaveBeenCalledWith('disconnected');
    });

    it('does nothing without an attempt', async () => {
      await attempts.detach(device({ attemptId: null }));
      expect(broker.detach).not.toHaveBeenCalled();
    });
  });
});
