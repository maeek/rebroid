import { ConflictException, Logger } from '@nestjs/common';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { AndroidApplicationStatus } from '../../android-apps/contracts/android-application-status';
import { ApplicationProfileMode } from '../../android-apps/contracts/application-profile-mode';
import {
  AutomationRunStartPolicy,
  type AdmitAutomationTargetWork,
  type AutomationRunTargetOptions,
} from './automation-runner-options';
import { AutomationRunnerTargetService } from './automation-runner-target.service';

const definition = { spec: { steps: [] } } as unknown as AutomationDefinition;
const unsupportedDefinition = {
  spec: { steps: [{ id: 'shell', uses: 'android.shell', with: {} }] },
} as unknown as AutomationDefinition;

const grant = {
  canUseInternet: true,
  defaultAiCapabilities: ['vision.observe'],
  maxOpenApps: 3,
  maxSessionSeconds: 600,
};

const managed = (overrides: object = {}) => ({
  id: 'device-1',
  kind: 'managed' as const,
  ownerUserId: 'owner',
  status: AndroidApplicationStatus.Running,
  statusMessage: null,
  profileMode: ApplicationProfileMode.Persistent,
  profileName: 'default',
  ...overrides,
});

const external = (overrides: object = {}) => ({
  id: 'device-1',
  kind: 'external' as const,
  ownerUserId: 'owner',
  attachmentId: 'attachment-1',
  ...overrides,
});

const createService = (apps: Record<string, unknown> = {}) => {
  const port = {
    get: jest.fn().mockResolvedValue(managed()),
    captureAutomationTarget: jest
      .fn()
      .mockImplementation((app: object) =>
        Promise.resolve({ ...app, captured: true }),
      ),
    start: jest.fn().mockResolvedValue(undefined),
    withAutomationTarget: jest.fn().mockResolvedValue(undefined),
    ...apps,
  };
  const authorization = { assertAllowed: jest.fn().mockResolvedValue(grant) };
  const service = new AutomationRunnerTargetService(
    port as never,
    authorization as never,
    { assertEnabled: () => undefined } as never,
  );
  return { port, authorization, service };
};

const prepare = (
  service: AutomationRunnerTargetService,
  options: AutomationRunTargetOptions = {},
  overrides: { definition?: AutomationDefinition; signal?: AbortSignal } = {},
) =>
  service.prepareTarget({
    runId: 'run-1',
    ownerUserId: 'owner',
    targetDeviceId: 'device-1',
    definition: overrides.definition ?? definition,
    options,
    abortSignal: overrides.signal ?? new AbortController().signal,
    admitTargetWork: (operation) => operation(),
  });

describe('AutomationRunnerTargetService', () => {
  describe('external devices', () => {
    it('authorizes the verified attachment and captures the target', async () => {
      const { port, authorization, service } = createService({
        getAutomationDevice: jest.fn().mockResolvedValue(external()),
      });

      const prepared = await prepare(service, {
        targetAttachmentId: 'attachment-1',
      });

      expect(authorization.assertAllowed).toHaveBeenCalledWith(
        'owner',
        definition,
        'device-1',
        { operation: 'attach', attachmentId: 'attachment-1' },
        expect.any(AbortSignal),
      );
      expect(port.captureAutomationTarget).toHaveBeenCalledWith(
        external(),
        expect.any(AbortSignal),
      );
      expect(prepared).toMatchObject({
        target: { captured: true },
        canUseInternet: true,
        defaultAiCapabilities: ['vision.observe'],
      });
      expect(prepared.release).toBeUndefined();
    });

    it('reauthorizes the target with the command and grant markers', async () => {
      const assertWebhookGrant = jest.fn().mockResolvedValue(undefined);
      const { authorization, service } = createService({
        getAutomationDevice: jest.fn().mockResolvedValue(external()),
      });
      const prepared = await prepare(service, {
        targetAttachmentId: 'attachment-1',
        assertWebhookGrant,
        apiGrant: { apiTokenId: 'token-1' } as never,
      });
      authorization.assertAllowed.mockClear();

      await prepared.authorizeTarget?.(undefined, 'android.tap');

      expect(authorization.assertAllowed).toHaveBeenCalledWith(
        'owner',
        definition,
        'device-1',
        {
          webhook: true,
          operation: 'attach',
          attachmentId: 'attachment-1',
          apiTokenId: 'token-1',
          command: 'android.tap',
        },
        undefined,
      );
      expect(assertWebhookGrant).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['a different attachment', external(), 'attachment-2'],
      ['no attachment', external({ attachmentId: null }), undefined],
      ['another owner', external({ ownerUserId: 'other' }), 'attachment-1'],
      ['a managed device', managed(), 'attachment-1'],
    ])(
      'rejects %s as a changed attachment',
      async (_case, device, targetAttachmentId) => {
        const { port, authorization, service } = createService({
          getAutomationDevice: jest.fn().mockResolvedValue(device),
        });

        const error = await prepare(service, {
          targetKind: 'external',
          targetAttachmentId,
        }).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(ConflictException);
        expect((error as ConflictException).getResponse()).toMatchObject({
          code: 'external_adb_attachment_changed',
        });
        expect(authorization.assertAllowed).not.toHaveBeenCalled();
        expect(port.captureAutomationTarget).not.toHaveBeenCalled();
      },
    );

    it('rejects workflows that use commands external devices do not support', async () => {
      const { authorization, service } = createService({
        getAutomationDevice: jest.fn().mockResolvedValue(external()),
      });

      await expect(
        prepare(
          service,
          { targetAttachmentId: 'attachment-1' },
          { definition: unsupportedDefinition },
        ),
      ).rejects.toThrow('which this external device does not support');
      expect(authorization.assertAllowed).not.toHaveBeenCalled();
    });

    it('connects an unattended device, then releases the attachment it made', async () => {
      const getAutomationDevice = jest
        .fn()
        .mockResolvedValueOnce(
          external({ attachmentId: null, unattendedConnect: true }),
        )
        .mockResolvedValueOnce(external({ attachmentId: 'attachment-new' }));
      const connectExternalUnattended = jest
        .fn()
        .mockResolvedValue({ attachmentId: 'attachment-new', connected: true });
      const releaseExternalUnattended = jest.fn().mockResolvedValue(undefined);
      const { authorization, service } = createService({
        getAutomationDevice,
        connectExternalUnattended,
        releaseExternalUnattended,
      });
      const phases: string[] = [];

      const prepared = await service.prepareTarget({
        ownerUserId: 'owner',
        targetDeviceId: 'device-1',
        definition,
        options: {},
        abortSignal: new AbortController().signal,
        admitTargetWork: (operation) => operation(),
        onPreparationPhase: (phase) => {
          phases.push(phase);
          return Promise.resolve();
        },
      });

      expect(phases).toEqual(['checking-target', 'connecting-device']);
      expect(authorization.assertAllowed).toHaveBeenNthCalledWith(
        1,
        'owner',
        definition,
        'device-1',
        { operation: 'connect' },
        expect.any(AbortSignal),
      );
      expect(connectExternalUnattended).toHaveBeenCalledWith(
        'device-1',
        'owner',
        { maxOpenDevices: 3, maxSessionSeconds: 600 },
        expect.any(AbortSignal),
      );
      expect(authorization.assertAllowed).toHaveBeenLastCalledWith(
        'owner',
        definition,
        'device-1',
        { operation: 'attach', attachmentId: 'attachment-new' },
        expect.any(AbortSignal),
      );

      await prepared.release?.();
      expect(releaseExternalUnattended).toHaveBeenCalledWith(
        'device-1',
        'attachment-new',
      );
    });

    it('does not release an attachment that already existed', async () => {
      const getAutomationDevice = jest
        .fn()
        .mockResolvedValue(external({ unattendedConnect: true }));
      const releaseExternalUnattended = jest.fn();
      const { service } = createService({
        getAutomationDevice,
        connectExternalUnattended: jest.fn().mockResolvedValue({
          attachmentId: 'attachment-1',
          connected: false,
        }),
        releaseExternalUnattended,
      });

      const prepared = await prepare(service);

      expect(prepared.release).toBeUndefined();
      expect(releaseExternalUnattended).not.toHaveBeenCalled();
    });

    it('releases the new attachment when preparation fails afterwards', async () => {
      const getAutomationDevice = jest
        .fn()
        .mockResolvedValueOnce(
          external({ attachmentId: null, unattendedConnect: true }),
        )
        .mockResolvedValueOnce(external({ attachmentId: 'attachment-new' }));
      const releaseExternalUnattended = jest
        .fn()
        .mockRejectedValue(new Error('release failed'));
      const { service } = createService({
        getAutomationDevice,
        connectExternalUnattended: jest.fn().mockResolvedValue({
          attachmentId: 'attachment-new',
          connected: true,
        }),
        releaseExternalUnattended,
        captureAutomationTarget: jest
          .fn()
          .mockRejectedValue(new Error('capture failed')),
      });

      const warn = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);

      await expect(prepare(service)).rejects.toThrow('capture failed');
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('automation run run-1 failed: release failed'),
      );
      warn.mockRestore();
      expect(releaseExternalUnattended).toHaveBeenCalledWith(
        'device-1',
        'attachment-new',
      );
    });

    it('releases the new attachment when reading the connected device fails', async () => {
      const releaseExternalUnattended = jest.fn().mockResolvedValue(undefined);
      const { service } = createService({
        getAutomationDevice: jest
          .fn()
          .mockResolvedValueOnce(
            external({ attachmentId: null, unattendedConnect: true }),
          )
          .mockRejectedValueOnce(new Error('read failed')),
        connectExternalUnattended: jest.fn().mockResolvedValue({
          attachmentId: 'attachment-new',
          connected: true,
        }),
        releaseExternalUnattended,
      });

      await expect(prepare(service)).rejects.toThrow('read failed');
      expect(releaseExternalUnattended).toHaveBeenCalledWith(
        'device-1',
        'attachment-new',
      );
    });

    it('refuses unattended connection when the port cannot connect devices', async () => {
      const { service } = createService({
        getAutomationDevice: jest
          .fn()
          .mockResolvedValue(
            external({ attachmentId: null, unattendedConnect: true }),
          ),
      });

      await expect(prepare(service)).rejects.toThrow(
        'External devices are unavailable.',
      );
    });
  });

  describe('managed devices', () => {
    it('attaches to a running device with the persistent default profile', async () => {
      const { port, authorization, service } = createService();

      const prepared = await prepare(service);

      expect(authorization.assertAllowed).toHaveBeenCalledTimes(1);
      expect(authorization.assertAllowed).toHaveBeenCalledWith(
        'owner',
        definition,
        'device-1',
        { operation: 'attach', profileMode: undefined, profileName: undefined },
        expect.any(AbortSignal),
      );
      expect(port.start).not.toHaveBeenCalled();
      expect(prepared).toMatchObject({
        target: { id: 'device-1', captured: true },
        canUseInternet: true,
      });
    });

    it('requires a running device unless the run may start it', async () => {
      const { port, service } = createService({
        get: jest
          .fn()
          .mockResolvedValue(
            managed({ status: AndroidApplicationStatus.Stopped }),
          ),
      });

      await expect(
        prepare(service, {
          startPolicy: AutomationRunStartPolicy.RequireRunning,
        }),
      ).rejects.toThrow(
        'Application must be running before this automation can run.',
      );
      expect(port.start).not.toHaveBeenCalled();
    });

    it('rejects a running device on another profile', async () => {
      const { port, service } = createService({
        get: jest
          .fn()
          .mockResolvedValue(
            managed({ profileMode: ApplicationProfileMode.Temporary }),
          ),
      });

      await expect(prepare(service)).rejects.toThrow(
        'Application is running with profile "default" (temporary)',
      );
      expect(port.captureAutomationTarget).not.toHaveBeenCalled();
    });

    it('starts a stopped device with the requested profile and authorizes again before attaching', async () => {
      const get = jest
        .fn()
        .mockResolvedValueOnce(
          managed({ status: AndroidApplicationStatus.Stopped }),
        )
        .mockResolvedValueOnce(
          managed({ status: AndroidApplicationStatus.Stopped }),
        )
        .mockResolvedValue(
          managed({
            profileMode: ApplicationProfileMode.Temporary,
            profileName: 'scratch',
          }),
        );
      const { port, authorization, service } = createService({ get });
      const admitted = jest.fn();
      const admitTargetWork: AdmitAutomationTargetWork = (operation) => {
        admitted();
        return operation();
      };

      const prepared = await service.prepareTarget({
        ownerUserId: 'owner',
        targetDeviceId: 'device-1',
        definition,
        options: {
          startPolicy: AutomationRunStartPolicy.StartIfNeeded,
          targetProfileMode: ApplicationProfileMode.Temporary,
          targetProfileName: ' scratch ',
        },
        abortSignal: new AbortController().signal,
        admitTargetWork,
      });

      const profile = {
        profileMode: ApplicationProfileMode.Temporary,
        profileName: 'scratch',
      };
      expect(admitted).toHaveBeenCalledTimes(1);
      expect(port.start).toHaveBeenCalledWith('device-1', profile, 3);
      expect(
        authorization.assertAllowed.mock.calls.map(
          ([, , , target]: [unknown, unknown, unknown, object]) => target,
        ),
      ).toEqual([
        { operation: 'start', ...profile },
        { operation: 'attach', ...profile },
      ]);
      expect(prepared.target).toMatchObject({ profileName: 'scratch' });
    });

    it('fails when the device ends in an error while starting', async () => {
      const get = jest
        .fn()
        .mockResolvedValueOnce(
          managed({ status: AndroidApplicationStatus.Stopped }),
        )
        .mockResolvedValueOnce(
          managed({ status: AndroidApplicationStatus.Stopped }),
        )
        .mockResolvedValue(
          managed({
            status: AndroidApplicationStatus.Error,
            statusMessage: 'boot failed',
          }),
        );
      const { port, service } = createService({ get });

      await expect(
        prepare(service, {
          startPolicy: AutomationRunStartPolicy.StartIfNeeded,
        }),
      ).rejects.toThrow(
        'Application could not be started for automation run: boot failed.',
      );
      expect(port.captureAutomationTarget).not.toHaveBeenCalled();
    });
  });

  it('stops before reading the target when the run is already aborted', async () => {
    const { port, service } = createService();
    const controller = new AbortController();
    controller.abort();

    await expect(
      prepare(service, {}, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(port.get).not.toHaveBeenCalled();
  });

  it('checks that a captured target is still current', async () => {
    const { port, service } = createService();
    const target = { id: 'device-1' } as never;
    const signal = new AbortController().signal;

    await service.assertStillCurrent(target, signal);

    expect(port.withAutomationTarget).toHaveBeenCalledWith(
      target,
      signal,
      expect.any(Function),
    );
  });
});
