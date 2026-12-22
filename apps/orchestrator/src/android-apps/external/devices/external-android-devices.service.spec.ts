import { deviceLedger } from '../../testing/device-ledger';
import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsLifecycleTransitionService } from '../../common/services/android-apps-lifecycle-transition.service';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import {
  AndroidAppLifecycleJob,
  AndroidAppLifecycleJobKind,
} from '../../persistence/android-app-lifecycle-job.entity';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { LifecycleJobsRepository } from '../../persistence/lifecycle-jobs.repository';
import { SerializedSqliteDataSource } from '../../../database/serialized-sqlite-data-source';
import { orchestratorMigrations } from '../../../database/migrations';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { ExternalAndroidDeviceDto } from './external-android-device.dto';
import { ExternalAndroidDevice } from './external-android-device.entity';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import { ExternalDeviceAttempts } from './external-device-attempts.service';
import { ExternalDeviceOperationLock } from './external-device-operation-lock';
import { ExternalDevicePolicyService } from './external-device-policy.service';
import { ExternalDeviceRememberedVerification } from './external-device-remembered-verification.service';
import { ExternalDeviceUnattendedConnect } from './external-device-unattended-connect.service';
import { ExternalDevicesRepository } from './external-devices.repository';
import { ExternalDevicesSweeper } from './external-devices-sweeper.service';

describe('external device enrollment', () => {
  const admin = { userId: 'admin', administrator: true };
  const owner = { userId: 'owner', administrator: false, canUse: true };
  const ownerEnroller = { ...owner, canEnroll: true };
  const outsider = { userId: 'outsider', administrator: false, canUse: true };
  const endpoint = '192.168.1.20:5555';
  const makeInput = () => ({
    name: 'Android VM',
    transport: 'tcp' as const,
    endpoint,
  });
  let db: DataSource;
  let service: ExternalAndroidDevicesService;
  let unattended: ExternalDeviceUnattendedConnect;
  let sweeper: ExternalDevicesSweeper;
  let config: ConfigService;
  const publish = jest.fn();
  const externalEnabled = jest.fn();
  const quotaEnabled = jest.fn();
  const inactivitySeconds = jest.fn();
  const features = {
    isEnabled: (key: string) =>
      key === 'feature.resource-quota' ? quotaEnabled() : externalEnabled(),
    assertEnabled: jest.fn(),
  };
  const broker = {
    enabled: true,
    listCandidates: jest.fn(),
    resolveCandidate: jest.fn(),
    connect: jest.fn(),
    verify: jest.fn(),
    verifyTrusted: jest.fn(),
    trust: jest.fn(),
    untrust: jest.fn(),
    inspect: jest.fn(),
    detach: jest.fn(),
    checkReadiness: jest.fn(),
    checkTcpEndpoint: jest.fn(),
    pairWireless: jest.fn(),
    synchronizeViewerFeatures: jest.fn(),
    listViewers: jest.fn(),
  };

  const createServices = (settings: object) => {
    const devices = new ExternalDevicesRepository(
      db.getRepository(ExternalAndroidDevice),
      { publish },
    );
    const client = broker as unknown as ExternalAdbBrokerClient;
    const policy = new ExternalDevicePolicyService(
      devices,
      client,
      config,
      features as never,
      settings as never,
    );
    const attempts = new ExternalDeviceAttempts(devices, client);
    const lock = new ExternalDeviceOperationLock();
    const remembered = new ExternalDeviceRememberedVerification(
      devices,
      client,
      policy,
      attempts,
    );
    service = new ExternalAndroidDevicesService(
      devices,
      client,
      policy,
      attempts,
      lock,
      remembered,
      deviceLedger(features),
    );
    unattended = new ExternalDeviceUnattendedConnect(
      devices,
      client,
      policy,
      attempts,
      lock,
      service,
      remembered,
    );
    sweeper = new ExternalDevicesSweeper(
      devices,
      client,
      policy,
      attempts,
      lock,
      features as never,
      settings as never,
    );
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    externalEnabled.mockReturnValue(true);
    quotaEnabled.mockReturnValue(true);
    inactivitySeconds.mockReturnValue(0);
    broker.checkReadiness.mockResolvedValue({
      externalAdb: { usb: 'not_configured' },
    });
    broker.synchronizeViewerFeatures.mockResolvedValue({ revision: 1 });
    broker.listViewers.mockResolvedValue({ items: [] });
    db = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [
        ExternalAndroidDevice,
        AndroidApplication,
        AndroidAppLifecycleJob,
      ],
      migrations: orchestratorMigrations,
      migrationsRun: true,
    }).initialize();
    config = new ConfigService({
      app: { externalAdb: { tcpEndpoints: [endpoint] } },
    });
    createServices({
      getSettings: async () => ({
        defaultInactivityTimeoutSeconds: inactivitySeconds(),
      }),
      readExternalAdbTcpPolicy: async () => undefined,
      readExternalDeviceTrustPolicy: async () => undefined,
    });
  });

  afterEach(async () => db.destroy());

  it('tells the owner of every change, but not of an observation without news', async () => {
    const attachmentId = '3f0c2b7a-5d0e-4a53-9c1a-0f2f6a1c9e10';
    const announced = () => {
      const calls = [...publish.mock.calls];
      publish.mockClear();
      for (const call of calls)
        expect(call).toEqual(['devices', { ownerUserId: 'owner' }]);
      return calls.length;
    };
    const observe =
      (state: string) => async (_id: string, attemptId: string) => ({
        state,
        attemptId,
        attachmentId: state === 'ready' ? attachmentId : null,
        failure: null,
        observedAt: new Date().toISOString(),
      });
    const device = await service.register(makeInput(), ownerEnroller);
    expect(announced()).toBe(1);
    await expect(
      service.register(makeInput(), ownerEnroller),
    ).rejects.toMatchObject({ status: 409 });
    expect(announced()).toBe(0);

    // The refused limit rolls the reservation back.
    await expect(service.connect(device.id, owner, 0)).rejects.toMatchObject({
      status: 409,
    });
    expect(announced()).toBe(0);

    broker.connect.mockImplementation(observe('awaiting_verification'));
    broker.inspect.mockImplementation(observe('awaiting_verification'));
    await service.connect(device.id, owner);
    expect(announced()).toBe(2);
    await sweeper.synchronize();
    await sweeper.synchronize();
    expect(announced()).toBe(0);

    broker.inspect.mockImplementation(observe('ready'));
    await sweeper.synchronize();
    expect(announced()).toBe(1);
    const before = await service.get(device.id, owner);
    // Observation times are in milliseconds: the next one must not fall into the same one.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await sweeper.synchronize();
    await service.recordAttachmentActivity(device.id, attachmentId);
    const after = await service.get(device.id, owner);
    expect(after.connection.observedAt).not.toBe(before.connection.observedAt);
    expect(announced()).toBe(0);

    // The broker is gone: the device is offline once, however often it is tried again.
    broker.inspect.mockRejectedValue(new Error('unreachable'));
    broker.detach.mockRejectedValue(new Error('unreachable'));
    await sweeper.synchronize();
    expect(announced()).toBe(1);
    await sweeper.synchronize();
    await sweeper.synchronize();
    expect(announced()).toBe(0);

    broker.detach.mockResolvedValue(undefined);
    await service.disconnect(device.id, owner);
    expect(announced()).toBeGreaterThan(0);
    await service.forget(device.id, owner);
    expect(announced()).toBe(1);
  });

  it('admits devices in an allowed CIDR independently of port', async () => {
    config.set('app.externalAdb.tcpEndpoints', ['192.168.1.0/24']);
    await expect(
      service.register(makeInput(), ownerEnroller),
    ).resolves.toMatchObject({ ownerUserId: owner.userId });
    await expect(
      service.register(
        { ...makeInput(), endpoint: '192.168.1.21:6666' },
        ownerEnroller,
      ),
    ).resolves.toMatchObject({ ownerUserId: owner.userId });
    await expect(
      service.register(
        { ...makeInput(), endpoint: '192.168.2.21:6666' },
        ownerEnroller,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('requires both enrollment and use to submit wireless pairing details', async () => {
    const input = { method: 'code', endpoint, password: '012345' } as const;
    await expect(service.pairWireless(input, owner)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      service.pairWireless(input, { ...ownerEnroller, canUse: false }),
    ).rejects.toMatchObject({ status: 403 });
    expect(broker.pairWireless).not.toHaveBeenCalled();
    broker.pairWireless.mockResolvedValue({ status: 'paired' });
    await expect(service.pairWireless(input, ownerEnroller)).resolves.toEqual({
      status: 'paired',
    });
    expect(broker.pairWireless).toHaveBeenCalledWith(input);
  });

  it('updates a rotated connection port only in an authorized reservation', async () => {
    config.set('app.externalAdb.tcpEndpoints', ['192.168.1.20/32']);
    const device = await service.register(makeInput(), ownerEnroller);
    const changed = '192.168.1.20:38115';
    await expect(
      service.connect(device.id, owner, 1, undefined, changed),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.connect(
        device.id,
        ownerEnroller,
        1,
        undefined,
        '192.168.1.21:38115',
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.connect(device.id, ownerEnroller, 0, undefined, changed),
    ).rejects.toMatchObject({ status: 409 });
    expect((await service.get(device.id, owner)).selector).toEqual(endpoint);
    broker.connect.mockImplementation(
      async (_id: string, attemptId: string) => ({
        state: 'awaiting_verification',
        attemptId,
        attachmentId: null,
        observedAt: null,
        failure: null,
      }),
    );
    const connected = await service.connect(
      device.id,
      ownerEnroller,
      1,
      undefined,
      changed,
    );
    expect(connected.selector).toEqual(changed);
    await expect(
      service.connect(device.id, ownerEnroller, 1, undefined, endpoint),
    ).rejects.toMatchObject({ status: 409 });
    expect(broker.connect).toHaveBeenCalledTimes(1);
  });

  it('checks only approved endpoints for enrollers without registering an attachment', async () => {
    await expect(
      service.checkTcpEndpoint(endpoint, owner),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.checkTcpEndpoint('192.168.1.20:5556', ownerEnroller),
    ).resolves.toEqual({ status: 'not_allowed' });
    expect(broker.synchronizeViewerFeatures).not.toHaveBeenCalled();
    expect(broker.checkTcpEndpoint).not.toHaveBeenCalled();

    broker.checkTcpEndpoint.mockResolvedValueOnce({ status: 'reachable' });
    await expect(
      service.checkTcpEndpoint(endpoint, ownerEnroller),
    ).resolves.toEqual({ status: 'reachable' });
    expect(broker.checkTcpEndpoint).toHaveBeenCalledWith(
      endpoint,
      expect.any(AbortSignal),
    );
    expect(broker.connect).not.toHaveBeenCalled();
    await expect(service.list(ownerEnroller)).resolves.toEqual([]);
  });

  it('grants enrollment separately from use and keeps delegated enrollment owner-scoped', async () => {
    const enroller = {
      userId: owner.userId,
      administrator: false,
      canEnroll: true,
    };
    await expect(service.register(makeInput(), owner)).rejects.toMatchObject({
      status: 403,
    });
    const device = await service.register(makeInput(), enroller);
    expect(device.ownerUserId).toBe(enroller.userId);
    await expect(service.connect(device.id, enroller)).rejects.toMatchObject({
      status: 403,
    });
    expect(broker.connect).not.toHaveBeenCalled();
  });

  it('restricts USB discovery, enrollment and attachment to the owning administrator', async () => {
    const usb = {
      name: 'Phone',
      transport: 'usb' as const,
      candidateId: randomUUID(),
    };
    await expect(service.candidates(ownerEnroller)).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.register(usb, ownerEnroller)).rejects.toMatchObject({
      status: 403,
    });
    expect(broker.resolveCandidate).not.toHaveBeenCalled();
    broker.resolveCandidate.mockResolvedValue({
      selector: 'test-usb-selector',
    });
    const device = await service.register(usb, admin);
    expect(device.ownerUserId).toBe(admin.userId);
    const otherAdmin = { administrator: true, userId: 'other-admin' };
    await expect(service.list(otherAdmin)).resolves.toEqual([]);
    await expect(service.connect(device.id, otherAdmin)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      service.get(device.id, { ...admin, administrator: false }),
    ).rejects.toMatchObject({ status: 404 });
    expect(broker.connect).not.toHaveBeenCalled();
  });

  it('distinguishes feature intent from authenticated broker readiness', async () => {
    externalEnabled.mockReturnValue(false);
    await expect(service.availability()).resolves.toEqual({
      enabled: false,
      status: 'feature_disabled',
    });
    expect(broker.synchronizeViewerFeatures).not.toHaveBeenCalled();
    expect(broker.checkReadiness).not.toHaveBeenCalled();

    externalEnabled.mockReturnValue(true);
    broker.synchronizeViewerFeatures.mockRejectedValueOnce(
      new Error('unreachable'),
    );
    await expect(service.availability()).resolves.toEqual({
      enabled: false,
      status: 'broker_unavailable',
    });
    broker.checkReadiness.mockRejectedValueOnce(new Error('keys unavailable'));
    await expect(service.availability()).resolves.toEqual({
      enabled: false,
      status: 'broker_unavailable',
    });
    await expect(service.availability()).resolves.toEqual({
      enabled: true,
      status: 'available',
      usb: 'not_configured',
      rememberDevices: false,
    });
    expect(broker.connect).not.toHaveBeenCalled();
  });

  it('blocks new connections and retires attempts when the feature is disabled', async () => {
    const device = await service.register(makeInput(), ownerEnroller);
    broker.connect.mockImplementation(
      async (_id: string, attemptId: string) => ({
        state: 'awaiting_verification',
        attemptId,
        attachmentId: null,
        failure: null,
        observedAt: null,
      }),
    );
    broker.detach.mockResolvedValue({ detached: true });
    const connected = await service.connect(device.id, owner);
    externalEnabled.mockReturnValue(false);

    await expect(service.connect(device.id, owner)).rejects.toThrow(
      'External ADB is disabled',
    );
    await sweeper.synchronize();
    expect(broker.detach).toHaveBeenCalledWith(device.id, connected.attemptId);
    await expect(service.get(device.id, owner)).resolves.toMatchObject({
      attemptId: null,
      connection: { state: 'offline', attachmentId: null },
    });
  });

  it('detaches a verified attachment that exceeded the trusted inactivity limit', async () => {
    const device = await service.register(makeInput(), ownerEnroller);
    broker.connect.mockImplementation(
      async (_id: string, attemptId: string) => ({
        state: 'awaiting_verification',
        attemptId,
        attachmentId: null,
        failure: null,
        observedAt: null,
      }),
    );
    const connected = await service.connect(device.id, owner, 1, 10);
    broker.verify.mockResolvedValue({
      ...connected.connection,
      state: 'ready',
      attachmentId: randomUUID(),
    });
    broker.detach.mockResolvedValue({ detached: true });
    await service.verify(device.id, connected.attemptId!, 'challenge', admin);
    await db
      .getRepository(ExternalAndroidDevice)
      .update(device.id, { lastActivityAt: new Date(Date.now() - 11_000) });

    await sweeper.synchronize();

    expect(broker.detach).toHaveBeenCalledWith(device.id, connected.attemptId);
    await expect(service.get(device.id, owner)).resolves.toMatchObject({
      attemptId: null,
      connection: {
        state: 'offline',
        failure: 'attempt_expired',
        attachmentId: null,
      },
    });
  });

  it('detaches a verified attachment idle past the default inactivity timeout', async () => {
    inactivitySeconds.mockReturnValue(10);
    quotaEnabled.mockReturnValue(false);
    const device = await service.register(makeInput(), ownerEnroller);
    broker.connect.mockImplementation(
      async (_id: string, attemptId: string) => ({
        state: 'awaiting_verification',
        attemptId,
        attachmentId: null,
        failure: null,
        observedAt: null,
      }),
    );
    const connected = await service.connect(device.id, owner);
    broker.verify.mockResolvedValue({
      ...connected.connection,
      state: 'ready',
      attachmentId: randomUUID(),
    });
    broker.detach.mockResolvedValue({ detached: true });
    await service.verify(device.id, connected.attemptId!, 'challenge', admin);
    await db
      .getRepository(ExternalAndroidDevice)
      .update(device.id, { lastActivityAt: new Date(Date.now() - 11_000) });

    await sweeper.synchronize();

    expect(broker.detach).toHaveBeenCalledWith(device.id, connected.attemptId);
    await expect(service.get(device.id, owner)).resolves.toMatchObject({
      attemptId: null,
      connection: { state: 'offline', failure: 'attempt_expired' },
    });
  });

  it('enforces the open-device limit only while resource quotas are enabled', async () => {
    const device = await service.register(makeInput(), ownerEnroller);
    broker.connect.mockImplementation(
      async (_id: string, attemptId: string) => ({
        state: 'awaiting_verification',
        attemptId,
        attachmentId: null,
        failure: null,
        observedAt: null,
      }),
    );

    await expect(service.connect(device.id, owner, 0)).rejects.toMatchObject({
      response: { code: 'open_app_quota_exceeded' },
    });
    expect(broker.connect).not.toHaveBeenCalled();
    await expect(service.get(device.id, owner)).resolves.toMatchObject({
      attemptId: null,
    });

    quotaEnabled.mockReturnValue(false);
    await expect(service.connect(device.id, owner, 0)).resolves.toMatchObject({
      connection: { state: 'awaiting_verification' },
    });
  });

  it('admits only one concurrent managed Start or external Connect for the last slot', async () => {
    const device = await service.register(makeInput(), ownerEnroller);
    const managed = await db.getRepository(AndroidApplication).save({
      name: 'Managed fixture',
      ownerUserId: owner.userId,
      containerImage: 'image',
      containerName: 'managed',
      networkName: 'managed',
      volumeName: 'managed',
      networkPolicyAllowCidrs: '[]',
      savedProfilesJson: '[]',
      status: AndroidApplicationStatus.Stopped,
      lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
    });
    const transitions = new AndroidAppsLifecycleTransitionService(
      db,
      { appendLifecycle: jest.fn() } as never,
      deviceLedger({ isEnabled: () => true }),
      {} as never,
      new AndroidApplicationsRepository(db.getRepository(AndroidApplication)),
      new LifecycleJobsRepository(),
      { publish: jest.fn() },
    );
    broker.connect.mockImplementation(
      async (_id: string, attemptId: string) => ({
        state: 'awaiting_verification',
        attemptId,
        attachmentId: null,
        failure: null,
        observedAt: null,
      }),
    );

    const results = await Promise.allSettled([
      service.connect(device.id, owner, 1),
      transitions.beginJob(
        managed.id,
        AndroidAppLifecycleJobKind.Start,
        {
          status: AndroidApplicationStatus.Provisioning,
        },
        undefined,
        false,
        1,
      ),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({
      reason: { response: { code: 'open_app_quota_exceeded' } },
    });
    expect(broker.connect).toHaveBeenCalledTimes(
      results[0].status === 'fulfilled' ? 1 : 0,
    );
  });

  it('allows only one owner to claim the endpoint and hides it from other owners', async () => {
    await expect(service.register(makeInput(), owner)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      service.register({ ...makeInput(), endpoint: '127.0.0.1:5555' }, admin),
    ).rejects.toMatchObject({ status: 400 });
    const results = await Promise.allSettled([
      service.register(makeInput(), ownerEnroller),
      service.register(makeInput(), { ...outsider, canEnroll: true }),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);
    expect(await service.list(admin)).toHaveLength(1);
    expect(
      (await service.list(owner)).length +
        (await service.list(outsider)).length,
    ).toBe(1);
  });

  it('keeps verified screen dimensions and device profile through restart, disconnect, and reconnect with a legacy broker', async () => {
    const device = await service.register(makeInput(), ownerEnroller);
    broker.connect.mockImplementation(
      async (_id: string, attemptId: string) => ({
        state: 'awaiting_verification',
        attemptId,
        attachmentId: null,
        failure: null,
        observedAt: null,
      }),
    );
    const connection = (await service.connect(device.id, owner)).connection;
    const displaySize = { width: 2400, height: 1080 };
    const profile = {
      manufacturer: 'Google',
      model: 'Pixel 9',
      androidRelease: '16',
      sdk: '36',
      extraDisplay: 'second' as const,
    };
    broker.verify.mockResolvedValue({
      ...connection,
      state: 'ready',
      attachmentId: randomUUID(),
      displaySize,
      profile,
    });
    await service.verify(device.id, connection.attemptId!, 'challenge', admin);
    expect(
      (await service.get(device.id, owner)).connection.displaySize,
    ).toEqual(displaySize);
    await sweeper.onModuleInit();
    expect(
      (await service.get(device.id, owner)).connection.displaySize,
    ).toEqual(displaySize);
    await service.disconnect(device.id, owner);
    expect(
      (await service.get(device.id, owner)).connection.displaySize,
    ).toEqual(displaySize);
    expect((await service.get(device.id, owner)).connection.profile).toEqual(
      profile,
    );
    const reconnected = (await service.connect(device.id, owner)).connection;
    expect(reconnected.displaySize).toEqual(displaySize);
    expect(reconnected.profile).toEqual(profile);
  });

  it('binds verification to the current attempt and forgets only after detach', async () => {
    const device = await service.register(makeInput(), ownerEnroller);
    await expect(service.connect(device.id, outsider)).rejects.toMatchObject({
      status: 404,
    });
    broker.connect.mockImplementation(
      async (_id: string, attemptId: string) => ({
        state: 'awaiting_verification',
        attemptId,
        attachmentId: null,
        failure: null,
        observedAt: null,
      }),
    );
    const waiting = await service.connect(device.id, owner);
    const attempt = waiting.connection.attemptId!;
    expect(() =>
      service.verify(device.id, attempt, 'challenge', owner),
    ).toThrow('External device enrollment permission is required');
    await expect(
      service.verify(device.id, randomUUID(), 'challenge', admin),
    ).rejects.toMatchObject({ status: 409 });
    const attachmentId = randomUUID();
    broker.verify.mockResolvedValue({
      ...waiting.connection,
      state: 'ready',
      attachmentId,
    });
    expect(
      (await service.verify(device.id, attempt, 'challenge', admin)).connection
        .state,
    ).toBe('ready');
    await db.transaction(async (transaction) => {
      await expect(
        service.readOwnedAttachmentId(transaction, device.id, owner.userId),
      ).resolves.toBe(attachmentId);
      await expect(
        service.readOwnedAttachmentId(transaction, device.id, outsider.userId),
      ).resolves.toBeNull();
    });
    broker.detach.mockRejectedValueOnce(new Error('unreachable'));
    await expect(service.forget(device.id, owner)).rejects.toThrow(
      'unreachable',
    );
    expect(
      (await service.get(device.id, owner)).connection.attachmentId,
    ).toBeNull();
    broker.detach.mockResolvedValue({ detached: true });
    await service.forget(device.id, owner);
    expect(broker.detach).toHaveBeenLastCalledWith(device.id, attempt);
    await expect(service.get(device.id, owner)).rejects.toMatchObject({
      status: 404,
    });
  });

  describe('remembered devices', () => {
    const digest = 'a'.repeat(64);
    let policy: { enabled: boolean; days: 7 | 30 | null };
    const waiting = async (_id: string, attemptId: string) => ({
      state: 'awaiting_verification',
      attemptId,
      attachmentId: null,
      failure: null,
      observedAt: null,
    });
    const ready = async (_id: string, attemptId: string) => ({
      ...(await waiting(_id, attemptId)),
      state: 'ready',
      attachmentId: randomUUID(),
    });
    const remembered = async (id: string) =>
      ExternalAndroidDeviceDto.fromEntity(await service.get(id, owner));
    const rememberNewDevice = async () => {
      const device = await service.register(makeInput(), ownerEnroller);
      const first = await service.connect(device.id, ownerEnroller);
      const verified = await service.verify(
        device.id,
        first.connection.attemptId!,
        'phone_code',
        ownerEnroller,
        '123456',
      );
      await service.rememberAttachment(
        device.id,
        verified.connection.attachmentId!,
        ownerEnroller,
      );
      return { device, attemptId: first.connection.attemptId! };
    };

    beforeEach(() => {
      policy = { enabled: true, days: 30 };
      createServices({
        getSettings: async () => ({ defaultInactivityTimeoutSeconds: 0 }),
        readExternalAdbTcpPolicy: async () => undefined,
        readExternalDeviceTrustPolicy: async () => policy,
        updateExternalDeviceTrustPolicy: async (next: typeof policy) =>
          (policy = next),
      });
      broker.connect.mockImplementation(waiting);
      broker.verify.mockImplementation(ready);
      broker.verifyTrusted.mockImplementation(ready);
      broker.trust.mockResolvedValue({ digest });
      broker.untrust.mockResolvedValue({ removed: true });
      broker.detach.mockResolvedValue({ detached: true });
    });

    it('skips verification for enrollers until the secret or policy changes', async () => {
      const { device, attemptId } = await rememberNewDevice();
      expect(broker.trust).toHaveBeenCalledWith(device.id, attemptId);
      await expect(remembered(device.id)).resolves.toMatchObject({
        remembered: true,
        rememberedUntil: expect.any(String),
      });
      await service.disconnect(device.id, owner);

      // Connecting is separate from verification, so use alone still waits for an enroller.
      await service.connect(device.id, owner);
      expect(broker.verifyTrusted).not.toHaveBeenCalled();
      await service.disconnect(device.id, owner);

      const automatic = await service.connect(device.id, ownerEnroller);
      expect(automatic.connection.state).toBe('ready');
      expect(broker.verifyTrusted).toHaveBeenCalledWith(
        device.id,
        automatic.connection.attemptId,
        digest,
      );
      await service.disconnect(device.id, owner);

      // A missing or replaced secret falls back to the usual proof, once per attempt.
      broker.verifyTrusted.mockReset();
      broker.verifyTrusted.mockRejectedValue(new ConflictException());
      const fallback = await service.connect(device.id, ownerEnroller);
      expect(fallback.connection.state).toBe('awaiting_verification');
      broker.inspect.mockResolvedValue(fallback.connection);
      await service.refresh(device.id, ownerEnroller);
      expect(broker.verifyTrusted).toHaveBeenCalledTimes(1);
      await service.disconnect(device.id, owner);

      await service.updateTrustPolicy({ enabled: false, days: 30 });
      await expect(remembered(device.id)).resolves.toMatchObject({
        remembered: false,
        rememberedUntil: null,
      });
      const off = await service.connect(device.id, ownerEnroller);
      expect(broker.verifyTrusted).toHaveBeenCalledTimes(1);
      const verifiedOff = await service.verify(
        device.id,
        off.connection.attemptId!,
        'phone_code',
        ownerEnroller,
        '123456',
      );
      await expect(
        service.rememberAttachment(
          device.id,
          verifiedOff.connection.attachmentId!,
          ownerEnroller,
        ),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('expires remembered verification and forgets it on request', async () => {
      policy = { enabled: true, days: 7 };
      const { device, attemptId } = await rememberNewDevice();
      const { rememberedUntil } = await remembered(device.id);
      expect(Date.parse(rememberedUntil!) - Date.now()).toBeGreaterThan(
        6 * 86_400_000,
      );
      await service.updateTrustPolicy({ enabled: true, days: null });
      await expect(remembered(device.id)).resolves.toMatchObject({
        remembered: true,
        rememberedUntil: null,
      });

      await expect(
        service.forgetTrust(device.id, outsider),
      ).rejects.toMatchObject({ status: 404 });
      await service.forgetTrust(device.id, owner);
      expect(broker.untrust).toHaveBeenCalledWith(device.id, attemptId);
      await expect(remembered(device.id)).resolves.toMatchObject({
        remembered: false,
      });
      await service.disconnect(device.id, owner);

      const repository = db.getRepository(ExternalAndroidDevice);
      const again = await service.verify(
        device.id,
        (await service.connect(device.id, ownerEnroller)).connection.attemptId!,
        'phone_code',
        ownerEnroller,
        '123456',
      );
      await service.rememberAttachment(
        device.id,
        again.connection.attachmentId!,
        ownerEnroller,
      );
      await service.disconnect(device.id, owner);
      await repository.update(
        { id: device.id },
        { trustExpiresAt: new Date(Date.now() - 1_000) },
      );
      await expect(remembered(device.id)).resolves.toMatchObject({
        remembered: false,
      });
      const expired = await service.connect(device.id, ownerEnroller);
      expect(expired.connection.state).toBe('awaiting_verification');
      expect(broker.verifyTrusted).not.toHaveBeenCalled();
    });

    it('lists and forgets remembered devices of every owner for administrators only', async () => {
      const { device, attemptId } = await rememberNewDevice();

      await expect(service.listRemembered(owner)).rejects.toMatchObject({
        status: 403,
      });
      await expect(
        service.forgetTrustOfDevices([device.id], ownerEnroller),
      ).rejects.toMatchObject({ status: 403 });
      const listed = await service.listRemembered(admin);
      expect(
        listed.map(({ id, ownerUserId }) => ({ id, ownerUserId })),
      ).toEqual([{ id: device.id, ownerUserId: owner.userId }]);

      const forgotten = await service.forgetTrustOfDevices(
        [device.id, device.id, randomUUID()],
        admin,
      );
      expect(forgotten.map(({ id }) => id)).toEqual([device.id]);
      expect(broker.untrust).toHaveBeenCalledTimes(1);
      expect(broker.untrust).toHaveBeenCalledWith(device.id, attemptId);
      await expect(remembered(device.id)).resolves.toMatchObject({
        remembered: false,
        unattendedConnect: false,
      });
      await expect(service.listRemembered(admin)).resolves.toEqual([]);
    });

    it('remembers only the current verified attachment, with workflow access for its owner', async () => {
      const device = await service.register(makeInput(), ownerEnroller);
      const attempt = await service.connect(device.id, ownerEnroller);
      await expect(
        service.rememberAttachment(device.id, randomUUID(), ownerEnroller),
      ).rejects.toMatchObject({ status: 409 });
      const verified = await service.verify(
        device.id,
        attempt.connection.attemptId!,
        'phone_code',
        ownerEnroller,
        '123456',
      );
      const attachmentId = verified.connection.attachmentId!;
      await expect(
        service.rememberAttachment(device.id, randomUUID(), ownerEnroller),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        service.rememberAttachment(device.id, attachmentId, owner),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        service.rememberAttachment(device.id, attachmentId, admin, true),
      ).rejects.toMatchObject({ status: 403 });
      expect(broker.trust).not.toHaveBeenCalled();

      await service.rememberAttachment(
        device.id,
        attachmentId,
        ownerEnroller,
        true,
      );
      await expect(remembered(device.id)).resolves.toMatchObject({
        remembered: true,
        unattendedConnect: true,
      });

      // A device that cannot save the secret is not remembered, nor connected by workflows.
      config.set('app.externalAdb.tcpEndpoints', ['192.168.1.0/24']);
      const other = await service.register(
        { ...makeInput(), name: 'Other VM', endpoint: '192.168.1.21:5555' },
        ownerEnroller,
      );
      const otherAttempt = await service.connect(other.id, ownerEnroller);
      const otherVerified = await service.verify(
        other.id,
        otherAttempt.connection.attemptId!,
        'phone_code',
        ownerEnroller,
        '123456',
      );
      broker.trust.mockRejectedValueOnce(new ConflictException());
      await service.rememberAttachment(
        other.id,
        otherVerified.connection.attachmentId!,
        ownerEnroller,
        true,
      );
      await expect(remembered(other.id)).resolves.toMatchObject({
        remembered: false,
        unattendedConnect: false,
      });
    });

    it('lets workflows connect a remembered device only after the owner allows it', async () => {
      const { device } = await rememberNewDevice();
      await service.disconnect(device.id, owner);
      broker.detach.mockClear();
      const offline = await db
        .getRepository(ExternalAndroidDevice)
        .findOneByOrFail({ id: device.id });
      await expect(unattended.allowsUnattendedConnect(offline)).resolves.toBe(
        false,
      );
      await expect(
        unattended.connectUnattended(device.id, owner.userId, {}),
      ).rejects.toMatchObject({ status: 409 });

      // Only the owner, with enrollment and use, decides.
      await expect(
        service.setUnattendedConnect(device.id, owner, true),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        service.setUnattendedConnect(device.id, admin, true),
      ).rejects.toMatchObject({ status: 403 });
      await service.setUnattendedConnect(device.id, ownerEnroller, true);
      await expect(remembered(device.id)).resolves.toMatchObject({
        unattendedConnect: true,
      });

      const connection = await unattended.connectUnattended(
        device.id,
        owner.userId,
        { maxOpenDevices: 1 },
      );
      expect(connection).toEqual({
        attachmentId: expect.any(String),
        connected: true,
      });
      // Someone watching keeps the connection the run made.
      broker.listViewers.mockResolvedValueOnce({
        items: [{ runtimeId: connection.attachmentId, status: 'active' }],
      });
      await unattended.releaseUnattended(device.id, connection.attachmentId);
      expect(broker.detach).not.toHaveBeenCalled();
      await expect(
        unattended.connectUnattended(device.id, owner.userId, {}),
      ).resolves.toEqual({
        attachmentId: connection.attachmentId,
        connected: false,
      });
      await unattended.releaseUnattended(device.id, connection.attachmentId);
      expect(broker.detach).toHaveBeenCalledTimes(1);
      await expect(remembered(device.id)).resolves.toMatchObject({
        connection: { state: 'disconnected', attachmentId: null },
      });

      // A device that no longer holds the secret disconnects instead of waiting for a person.
      broker.verifyTrusted.mockRejectedValue(new ConflictException());
      await expect(
        unattended.connectUnattended(device.id, owner.userId, {}),
      ).rejects.toMatchObject({ status: 409 });
      expect(broker.detach).toHaveBeenCalledTimes(2);
      await expect(remembered(device.id)).resolves.toMatchObject({
        connection: { state: 'disconnected', attemptId: null },
      });

      await service.forgetTrust(device.id, owner);
      await expect(remembered(device.id)).resolves.toMatchObject({
        remembered: false,
        unattendedConnect: false,
      });
      await expect(
        service.setUnattendedConnect(device.id, ownerEnroller, true),
      ).rejects.toMatchObject({ status: 409 });
    });
  });
});
