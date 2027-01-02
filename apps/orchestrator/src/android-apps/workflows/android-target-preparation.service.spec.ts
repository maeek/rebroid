import { describe, it, expect, vi } from 'vitest';
import { needsOf } from '../../automations/testing/command-registry';
import { ConflictException } from '@nestjs/common';
import type { DeviceTarget } from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { AndroidApplicationStatus } from '../contracts/android-application-status';
import { ApplicationProfileMode } from '../contracts/application-profile-mode';
import {
  AutomationRunStartPolicy,
  type AdmitAutomationTargetWork,
  type AutomationRunTargetOptions,
} from '../../automations/runner/automation-runner-options';
import {
  targetAuthorizationOf,
  workflowTargetOf,
} from '../../automations/runner/automation-target-request';
import { AndroidTargetPreparationService } from './android-target-preparation.service';
import { openZones } from '../../zones/testing/open-zones';

const definition = { spec: { steps: [] } } as unknown as AutomationDefinition;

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
    get: vi.fn().mockResolvedValue(managed()),
    captureAutomationTarget: vi
      .fn()
      .mockImplementation((app: object) =>
        Promise.resolve({ ...app, captured: true }),
      ),
    start: vi.fn().mockResolvedValue(undefined),
    withAutomationTarget: vi.fn().mockResolvedValue(undefined),
    ...apps,
  };
  const authorization = { assertAllowed: vi.fn().mockResolvedValue(grant) };
  const service = new AndroidTargetPreparationService(
    port as never,
    { assertEnabled: () => undefined } as never,
    openZones(),
  );
  return { port, authorization, world: { service, authorization } };
};

type TargetWorld = ReturnType<typeof createService>['world'];

/** Prepares the device as the engine asks for it. */
const prepare = (
  { service, authorization }: TargetWorld,
  options: AutomationRunTargetOptions = {},
  overrides: Partial<Parameters<typeof service.prepareTarget>[0]> = {},
) => {
  const run = {
    ownerUserId: 'owner',
    definition: overrides.definition ?? definition,
  };
  return service.prepareTarget({
    ...run,
    needsOf,
    runId: 'run-1',
    target: workflowTargetOf('device-1', options) as DeviceTarget,
    authorization: targetAuthorizationOf(
      authorization,
      { ...run, target: workflowTargetOf('device-1', options) },
      options,
    ),
    signal: new AbortController().signal,
    admitWork: (operation) => operation(),
    ...overrides,
  });
};

describe('AndroidTargetPreparationService', () => {
  describe('external devices', () => {
    it('reauthorizes the target with the command and grant markers', async () => {
      const assertWebhookGrant = vi.fn().mockResolvedValue(undefined);
      const { authorization, world } = createService({
        getAutomationDevice: vi.fn().mockResolvedValue(external()),
      });
      const prepared = await prepare(world, {
        targetAttachmentId: 'attachment-1',
        assertWebhookGrant,
        apiGrant: { apiTokenId: 'token-1' } as never,
      });
      authorization.assertAllowed.mockClear();

      await prepared.authorizeTarget(undefined, 'android.tap');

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
        const { port, authorization, world } = createService({
          getAutomationDevice: vi.fn().mockResolvedValue(device),
        });

        const error = await prepare(world, {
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

    it('releases the new attachment when reading the connected device fails', async () => {
      const releaseExternalUnattended = vi.fn().mockResolvedValue(undefined);
      const { world } = createService({
        getAutomationDevice: vi
          .fn()
          .mockResolvedValueOnce(
            external({ attachmentId: null, unattendedConnect: true }),
          )
          .mockRejectedValueOnce(new Error('read failed')),
        connectExternalUnattended: vi.fn().mockResolvedValue({
          attachmentId: 'attachment-new',
          connected: true,
        }),
        releaseExternalUnattended,
      });

      await expect(prepare(world)).rejects.toThrow('read failed');
      expect(releaseExternalUnattended).toHaveBeenCalledWith(
        'device-1',
        'attachment-new',
      );
    });

    it('refuses unattended connection when the port cannot connect devices', async () => {
      const { world } = createService({
        getAutomationDevice: vi
          .fn()
          .mockResolvedValue(
            external({ attachmentId: null, unattendedConnect: true }),
          ),
      });

      await expect(prepare(world)).rejects.toThrow(
        'External devices are unavailable.',
      );
    });
  });

  describe('managed devices', () => {
    it('attaches to a running device with the persistent default profile', async () => {
      const { port, authorization, world } = createService();

      const prepared = await prepare(world);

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

    it('rejects a running device on another profile', async () => {
      const { port, world } = createService({
        get: vi
          .fn()
          .mockResolvedValue(
            managed({ profileMode: ApplicationProfileMode.Temporary }),
          ),
      });

      await expect(prepare(world)).rejects.toThrow(
        'Application is running with profile "default" (temporary)',
      );
      expect(port.captureAutomationTarget).not.toHaveBeenCalled();
    });

    it('starts a stopped device with the requested profile and authorizes again before attaching', async () => {
      const get = vi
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
      const { port, authorization, world } = createService({ get });
      const admitted = vi.fn();
      const admitTargetWork: AdmitAutomationTargetWork = (operation) => {
        admitted();
        return operation();
      };

      const prepared = await prepare(
        world,
        {
          startPolicy: AutomationRunStartPolicy.StartIfNeeded,
          targetProfileMode: ApplicationProfileMode.Temporary,
          targetProfileName: ' scratch ',
        },
        { admitWork: admitTargetWork },
      );

      const profile = {
        profileMode: ApplicationProfileMode.Temporary,
        profileName: 'scratch',
      };
      expect(admitted).toHaveBeenCalledTimes(1);
      expect(port.start).toHaveBeenCalledWith('device-1', profile, 3);
      expect(
        authorization.assertAllowed.mock.calls.map(
          ([, , , target]) => target as object,
        ),
      ).toEqual([
        { operation: 'start', ...profile },
        { operation: 'attach', ...profile },
      ]);
      expect(prepared.target).toMatchObject({ profileName: 'scratch' });
    });

    it('fails when the device ends in an error while starting', async () => {
      const get = vi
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
      const { port, world } = createService({ get });

      await expect(
        prepare(world, {
          startPolicy: AutomationRunStartPolicy.StartIfNeeded,
        }),
      ).rejects.toThrow(
        'Application could not be started for automation run: boot failed.',
      );
      expect(port.captureAutomationTarget).not.toHaveBeenCalled();
    });
  });
});
