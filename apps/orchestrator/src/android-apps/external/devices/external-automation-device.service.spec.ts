import { ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { DataSource, Repository } from 'typeorm';
import { SerializedSqliteDataSource } from '../../../database/serialized-sqlite-data-source';
import { InitializeSqliteSchema1800000009000 } from '../../../database/migrations/1800000009000-initialize-sqlite-schema';
import type { ExternalAutomationApplication } from '../../contracts/android-apps-automation.port';
import type { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { ExternalAndroidDevice } from './external-android-device.entity';
import type { ExternalAndroidDevicesService } from './external-android-devices.service';
import { ExternalAutomationDeviceService } from './external-automation-device.service';
import { ExternalDevicesRepository } from './external-devices.repository';
import type { ExternalDeviceUnattendedConnect } from './external-device-unattended-connect.service';

describe('ExternalAutomationDeviceService.assertCurrent', () => {
  let db: DataSource;
  let devices: Repository<ExternalAndroidDevice>;
  let service: ExternalAutomationDeviceService;
  const broker = { inspect: jest.fn() };
  const registrations = {
    assertEnabled: jest.fn(),
    recordAttachmentActivity: jest.fn(),
  };
  const metrics = { externalStaleAttachment: jest.fn() };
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
    jest.resetAllMocks();
    db = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [ExternalAndroidDevice],
      migrations: [InitializeSqliteSchema1800000009000],
      migrationsRun: true,
    }).initialize();
    devices = db.getRepository(ExternalAndroidDevice);
    service = new ExternalAutomationDeviceService(
      new ExternalDevicesRepository(devices),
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

  it('confirms the verified attachment with the broker and records activity', async () => {
    await store();
    const signal = new AbortController().signal;

    await expect(service.assertCurrent(expected, signal)).resolves.toEqual(
      expected,
    );
    expect(broker.inspect).toHaveBeenCalledWith(id, attemptId, signal);
    expect(registrations.recordAttachmentActivity).toHaveBeenCalledWith(
      id,
      attachmentId,
    );
    expect(metrics.externalStaleAttachment).not.toHaveBeenCalled();
  });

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

  it('stops when the run was cancelled', async () => {
    await store();
    await expect(
      service.assertCurrent(expected, AbortSignal.abort()),
    ).rejects.toThrow();
    expect(registrations.assertEnabled).not.toHaveBeenCalled();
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
});

describe('ExternalAutomationDeviceService.adapters', () => {
  const service = new ExternalAutomationDeviceService(
    {} as ExternalDevicesRepository,
    {} as ExternalAdbBrokerClient,
    {} as ExternalAndroidDevicesService,
    {} as ExternalDeviceUnattendedConnect,
  );
  const app: ExternalAutomationApplication = {
    id: 'device',
    kind: 'external',
    ownerUserId: 'owner',
    attachmentId: 'attachment',
  };

  it.each([
    'uiText',
    'rotateDisplay',
    'shell',
    'pushFile',
    'pullFile',
    'deleteFile',
    'fileExists',
    'listFiles',
  ] as const)('rejects the managed-only %s operation', async (operation) => {
    const call = service.adapters().adb[operation] as (
      ...args: unknown[]
    ) => Promise<unknown>;
    await expect(call(app)).rejects.toThrow(
      'This operation requires a managed device.',
    );
  });

  it('rejects network policy changes', async () => {
    const { networkPolicy } = service.adapters();
    await expect(
      networkPolicy.updateNetworkPolicy('device', {}),
    ).rejects.toThrow('This operation requires a managed device.');
    await expect(
      networkPolicy.changeAllowedCidr('device', {
        operation: 'add',
        cidr: '10.0.0.0/8',
      }),
    ).rejects.toThrow('This operation requires a managed device.');
  });
});
