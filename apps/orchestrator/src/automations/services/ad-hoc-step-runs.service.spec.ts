import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { FoundTarget } from '../../workflow-targets/contracts/workflow-targets.port';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { AutomationRunStartPolicy } from '../runner/automation-runner-options';
import { AdHocStepRunsService } from './ad-hoc-step-runs.service';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';

const setup = (device: FoundTarget) => {
  const runner = {
    enqueueSteps: vi.fn().mockResolvedValue({ id: 'run-1' }),
  };
  const definitions = {
    normalize: vi.fn((raw: unknown) => raw),
  };
  const targets = { assertOwnerAccess: vi.fn().mockResolvedValue(device) };
  const mapper = { run: vi.fn((run: { id: string }) => ({ ...run })) };
  const service = new AdHocStepRunsService(
    runner as unknown as AutomationRunnerService,
    definitions as unknown as AutomationDefinitionService,
    targets as unknown as AutomationTargetApplicationService,
    mapper as unknown as AutomationsDtoMapper,
  );
  return { service, runner, definitions, targets };
};

describe('AdHocStepRunsService', () => {
  it('runs validated steps on the running device and its current profile', async () => {
    const { service, runner, definitions } = setup({ offer: 'device' });

    await expect(
      service.run({
        ownerUserId: 'owner',
        targetDeviceId: 'device',
        steps: [
          {
            uses: 'android.tap',
            with: { x: '5%', y: '5%' },
            timeoutMs: 5000,
            onFailure: 'continue',
          },
        ],
        endWithPicture: true,
      }),
    ).resolves.toEqual({ id: 'run-1' });

    expect(definitions.normalize).toHaveBeenCalledWith(
      expect.objectContaining({
        spec: {
          inputs: [{ key: 'machine', type: 'android', required: true }],
          steps: [
            {
              id: 'step-1',
              uses: 'android.tap',
              with: { x: '5%', y: '5%' },
              timeoutMs: 5000,
              onFailure: 'continue',
            },
            {
              id: 'picture',
              uses: 'screen.capture',
              with: {},
              onFailure: 'continue',
            },
          ],
        },
      }),
    );
    expect(runner.enqueueSteps).toHaveBeenCalledWith(
      'owner',
      expect.anything(),
      {
        endsWithPicture: true,
        targetDeviceId: 'device',
        targetAttachmentId: undefined,
        currentProfileOnly: true,
        startPolicy: AutomationRunStartPolicy.RequireRunning,
      },
    );
  });

  it.each([
    ['the last step takes one', { targetDeviceId: 'device' }, 'screen.capture'],
    [
      'the kind has no screen',
      { target: { kind: 'container', name: 'web' } as const },
      'machine.stop',
    ],
  ])('adds no picture when %s', async (_, machine, uses) => {
    const { service, runner, definitions } = setup({ offer: 'device' });
    await service.run({
      ownerUserId: 'owner',
      ...machine,
      steps: [{ uses, with: {} }],
      endWithPicture: true,
    });
    const { spec } = definitions.normalize.mock.calls[0][0] as {
      spec: { steps: object[] };
    };
    expect(spec.steps).toHaveLength(1);
    expect(runner.enqueueSteps.mock.calls[0][2]).not.toHaveProperty(
      'endsWithPicture',
    );
  });

  it('requires the current attachment of an external device', async () => {
    const { service, runner } = setup({
      offer: 'external-device',
      attachment: { id: 'attachment-2', connectsForRuns: false },
    });

    await expect(
      service.run({
        ownerUserId: 'owner',
        targetDeviceId: 'phone',
        attachmentId: 'attachment-1',
        steps: [{ uses: 'android.tap', with: {} }],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(runner.enqueueSteps).not.toHaveBeenCalled();
  });

  it('tries a step on a virtual machine as a workflow for virtual machines', async () => {
    const { service, runner, definitions, targets } = setup({
      offer: 'virtual-machine',
    });
    const machine = { hostId: 'lab', uuid: 'uuid' };

    await service.run({
      ownerUserId: 'owner',
      target: { kind: 'virtual-machine', ...machine },
      steps: [{ uses: 'machine.start', with: {} }],
    });

    expect(definitions.normalize).toHaveBeenCalledWith(
      expect.objectContaining({
        spec: expect.objectContaining({
          inputs: [{ key: 'machine', type: 'virtual-machine', required: true }],
        }),
      }),
    );
    // The provider checks who owns the machine when the run is admitted.
    expect(targets.assertOwnerAccess).not.toHaveBeenCalled();
    expect(runner.enqueueSteps).toHaveBeenCalledWith(
      'owner',
      expect.anything(),
      {
        targetKind: 'virtual-machine',
        targetHostId: 'lab',
        targetDeviceId: 'uuid',
      },
    );
  });

  it('tries a step on a container workspace as a workflow for them', async () => {
    const { service, runner, definitions } = setup({
      offer: 'container-workspace',
    });
    await service.run({
      ownerUserId: 'owner',
      target: { kind: 'container-workspace', id: 'workspace' },
      steps: [{ uses: 'machine.start', with: {} }],
    });
    expect(definitions.normalize).toHaveBeenCalledWith(
      expect.objectContaining({
        spec: expect.objectContaining({
          inputs: [
            { key: 'machine', type: 'container-workspace', required: true },
          ],
        }),
      }),
    );
    expect(runner.enqueueSteps).toHaveBeenCalledWith(
      'owner',
      expect.anything(),
      {
        targetKind: 'container-workspace',
        targetHostId: 'container-workspaces',
        targetDeviceId: 'workspace',
      },
    );
  });

  it('runs several steps in order for an API token, also on a Docker container', async () => {
    const { service, runner, definitions } = setup({ offer: 'container' });
    await service.run({
      ownerUserId: 'owner',
      target: { kind: 'container', name: 'web' },
      steps: [
        { uses: 'container.readLogs', with: {} },
        { uses: 'machine.restart', with: {} },
      ],
      apiTokenId: 'token',
    });
    expect(definitions.normalize).toHaveBeenCalledWith(
      expect.objectContaining({
        spec: {
          inputs: [{ key: 'machine', type: 'docker', required: true }],
          steps: [
            { id: 'step-1', uses: 'container.readLogs', with: {} },
            { id: 'step-2', uses: 'machine.restart', with: {} },
          ],
        },
      }),
    );
    expect(runner.enqueueSteps).toHaveBeenCalledWith(
      'owner',
      expect.anything(),
      expect.objectContaining({
        targetKind: 'container',
        targetDeviceId: 'web',
        apiGrant: { apiTokenId: 'token' },
      }),
    );
  });

  it.each([
    ['no machine', {}],
    [
      'two machines',
      { targetDeviceId: 'device', target: { kind: 'device', id: 'other' } },
    ],
    [
      'a virtual machine with an attachment',
      {
        target: { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' },
        attachmentId: 'attachment-1',
      },
    ],
  ] as const)('refuses %s', async (_name, target) => {
    const { service, runner } = setup({ offer: 'device' });
    await expect(
      service.run({
        ownerUserId: 'owner',
        ...target,
        steps: [{ uses: 'machine.start', with: {} }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(runner.enqueueSteps).not.toHaveBeenCalled();
  });

  it('starts nothing when the step does not validate', async () => {
    const { service, runner, definitions } = setup({ offer: 'device' });
    definitions.normalize.mockImplementation(() => {
      throw new BadRequestException('Unknown command.');
    });

    await expect(
      service.run({
        ownerUserId: 'owner',
        targetDeviceId: 'device',
        steps: [{ uses: 'android.nope', with: {} }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(runner.enqueueSteps).not.toHaveBeenCalled();
  });
});
