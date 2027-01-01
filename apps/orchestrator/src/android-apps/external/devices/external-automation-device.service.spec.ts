import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { DataSource, Repository } from 'typeorm';
import type { ExternalAutomationApplication } from '../../contracts/android-apps-automation.port';
import type { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { ExternalAndroidDevice } from './external-android-device.entity';
import type { ExternalAndroidDevicesService } from './external-android-devices.service';
import { ExternalAutomationDeviceService } from './external-automation-device.service';
import { ExternalDevicesRepository } from './external-devices.repository';
import type { ExternalDeviceUnattendedConnect } from './external-device-unattended-connect.service';
import { openTestDatabase } from '../../../database/testing/open-test-database';

describe('ExternalAutomationDeviceService.assertCurrent', () => {
  let db: DataSource;
  let devices: Repository<ExternalAndroidDevice>;
  let service: ExternalAutomationDeviceService;
  const broker = { inspect: vi.fn(), automate: vi.fn(), installApk: vi.fn() };
  const registrations = {
    assertEnabled: vi.fn(),
    recordAttachmentActivity: vi.fn(),
  };
  const metrics = { externalStaleAttachment: vi.fn() };
  const id = randomUUID();
  const attemptId = randomUUID();
  const attachmentId = randomUUID();
  const expected: ExternalAutomationApplication = {
    id,
    kind: 'external',
    ownerUserId: 'owner',
    attachmentId,
    unattendedConnect: false,
  };
  const stale = { response: { code: 'external_adb_attachment_changed' } };

  const store = (patch: Partial<ExternalAndroidDevice> = {}) =>
    devices.save({
      id,
      name: 'Phone',
      ownerUserId: 'owner',
      transport: 'usb',
      selector: 'serial',
      attemptId,
      connection: {
        attemptId,
        attachmentId,
        state: 'ready',
        failure: null,
        observedAt: null,
      },
      ...patch,
    });

  beforeEach(async () => {
    vi.resetAllMocks();
    db = await openTestDatabase([ExternalAndroidDevice]);
    devices = db.getRepository(ExternalAndroidDevice);
    service = new ExternalAutomationDeviceService(
      new ExternalDevicesRepository(devices, { publish: vi.fn() }),
      broker as unknown as ExternalAdbBrokerClient,
      registrations as unknown as ExternalAndroidDevicesService,
      {} as ExternalDeviceUnattendedConnect,
      metrics as never,
    );
    broker.inspect.mockResolvedValue({ state: 'ready', attachmentId });
  });

  afterEach(() => db.destroy());

  const expectStale = async (target = expected) => {
    await expect(service.assertCurrent(target)).rejects.toMatchObject(stale);
    expect(metrics.externalStaleAttachment).toHaveBeenCalledWith('automation');
    expect(registrations.recordAttachmentActivity).not.toHaveBeenCalled();
  };

  it('stops before reading the device when external devices are disabled', async () => {
    await store();
    registrations.assertEnabled.mockImplementation(() => {
      throw new ForbiddenException('External ADB is disabled.');
    });
    await expect(service.assertCurrent(expected)).rejects.toThrow(
      'External ADB is disabled.',
    );
    expect(broker.inspect).not.toHaveBeenCalled();
  });

  it('hides a missing device and a device of another owner', async () => {
    await expect(service.assertCurrent(expected)).rejects.toMatchObject({
      status: 404,
    });
    await store({ ownerUserId: 'someone-else' });
    await expect(service.assertCurrent(expected)).rejects.toMatchObject({
      status: 404,
    });
    expect(broker.inspect).not.toHaveBeenCalled();
    expect(metrics.externalStaleAttachment).not.toHaveBeenCalled();
  });

  it('rejects a run queued without a verified attachment', async () => {
    await store();
    await expectStale({ ...expected, attachmentId: null });
    expect(broker.inspect).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<ExternalAndroidDevice>]>([
    [
      'reconnected with a new attachment',
      {
        connection: {
          attemptId,
          attachmentId: randomUUID(),
          state: 'ready',
          failure: null,
          observedAt: null,
        },
      },
    ],
    [
      'waiting for verification',
      {
        connection: {
          attemptId,
          attachmentId: null,
          state: 'awaiting_verification',
          failure: null,
          observedAt: null,
        },
      },
    ],
    [
      'offline with the old attachment',
      {
        connection: {
          attemptId,
          attachmentId,
          state: 'offline',
          failure: null,
          observedAt: null,
        },
      },
    ],
    ['detached', { attemptId: null }],
  ])('rejects a stored device that is %s', async (_label, patch) => {
    await store(patch);
    await expectStale();
    expect(broker.inspect).not.toHaveBeenCalled();
  });

  it.each([
    ['no longer ready', { state: 'offline', attachmentId }],
    [
      'on a different attachment',
      { state: 'ready', attachmentId: randomUUID() },
    ],
    ['without an attachment', { state: 'ready', attachmentId: null }],
  ])('rejects a broker observation %s', async (_label, observation) => {
    await store();
    broker.inspect.mockResolvedValue(observation);
    await expectStale();
  });

  it('does not record activity when the broker check fails or the run is cancelled meanwhile', async () => {
    await store();
    broker.inspect.mockRejectedValueOnce(new Error('broker unavailable'));
    await expect(service.assertCurrent(expected)).rejects.toThrow(
      'broker unavailable',
    );

    const controller = new AbortController();
    broker.inspect.mockImplementationOnce(async () => {
      controller.abort();
      return { state: 'ready', attachmentId };
    });
    await expect(
      service.assertCurrent(expected, controller.signal),
    ).rejects.toThrow();
    expect(registrations.recordAttachmentActivity).not.toHaveBeenCalled();
  });

  it('says that an action may have run when the broker loses its answer', async () => {
    const lost = new ServiceUnavailableException('Broker unavailable.');
    broker.automate.mockRejectedValue(lost);
    const { adb } = service.adapters();

    await expect(adb.tap(expected, 1, 2)).rejects.toMatchObject({
      status: 503,
      cause: { outcome: 'uncertain' },
    });
    await expect(adb.dumpUi(expected)).rejects.toBe(lost);
  });

  it('says whether an installation was refused or may have finished', async () => {
    const install = () =>
      service.installApk(expected, '/apk', { timeoutMs: 5_000 });
    broker.installApk.mockResolvedValueOnce({
      installed: false,
      reason: 'INSTALL_FAILED_USER_RESTRICTED',
    });
    await expect(install()).rejects.toMatchObject({
      outcome: 'failed',
      message:
        'Android did not install the APK (INSTALL_FAILED_USER_RESTRICTED).',
    });
    broker.installApk.mockRejectedValueOnce(
      new ServiceUnavailableException('Broker unavailable.'),
    );
    await expect(install()).rejects.toMatchObject({
      outcome: 'uncertain',
      timedOut: true,
    });
  });

  it('asks the broker for no more time than the run has left', async () => {
    broker.automate.mockResolvedValue({ stdout: '', stderr: '', exitCode: 0 });
    const { adb } = service.adapters();
    await adb.shell(expected, 'id', 60_000, undefined, Date.now() + 2_000);
    const [, , operation] = broker.automate.mock.calls[0] as [
      string,
      string,
      { timeoutMs: number },
    ];
    expect(operation.timeoutMs).toBeLessThanOrEqual(2_000);
    await expect(
      adb.shell(expected, 'id', 60_000, undefined, Date.now() - 1),
    ).rejects.toThrow('deadline');
    expect(broker.automate).toHaveBeenCalledTimes(1);
  });
});
