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
    enqueueStepTrial: jest.fn().mockResolvedValue({ id: 'run-1' }),
  };
  const definitions = {
    normalize: jest.fn((raw: unknown) => raw),
  };
  const targets = { assertOwnerAccess: jest.fn().mockResolvedValue(device) };
  const mapper = { run: jest.fn((run: { id: string }) => ({ ...run })) };
  const service = new AdHocStepRunsService(
    runner as unknown as AutomationRunnerService,
    definitions as unknown as AutomationDefinitionService,
    targets as unknown as AutomationTargetApplicationService,
    mapper as unknown as AutomationsDtoMapper,
  );
  return { service, runner, definitions, targets };
};

describe('AdHocStepRunsService', () => {
  it('runs one validated step on the running device and its current profile', async () => {
    const { service, runner, definitions } = setup({ offer: 'device' });

    await expect(
      service.run({
        ownerUserId: 'owner',
        targetDeviceId: 'device',
        uses: 'android.tap',
        with: { x: '5%', y: '5%' },
        timeoutMs: 5000,
      }),
    ).resolves.toEqual({ id: 'run-1' });

    expect(definitions.normalize).toHaveBeenCalledWith(
      expect.objectContaining({
        spec: {
          inputs: [{ key: 'machine', type: 'android', required: true }],
          steps: [
            {
              id: 'step',
              uses: 'android.tap',
              with: { x: '5%', y: '5%' },
              timeoutMs: 5000,
            },
          ],
        },
      }),
    );
    expect(runner.enqueueStepTrial).toHaveBeenCalledWith(
      'owner',
      expect.anything(),
      {
        targetDeviceId: 'device',
        targetAttachmentId: undefined,
        currentProfileOnly: true,
        startPolicy: AutomationRunStartPolicy.RequireRunning,
      },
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
        uses: 'android.tap',
        with: {},
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(runner.enqueueStepTrial).not.toHaveBeenCalled();
  });

  it('tries a step on a virtual machine as a workflow for virtual machines', async () => {
    const { service, runner, definitions, targets } = setup({
      offer: 'virtual-machine',
    });
    const machine = { hostId: 'lab', uuid: 'uuid' };

    await service.run({
      ownerUserId: 'owner',
      target: { kind: 'virtual-machine', ...machine },
      uses: 'machine.start',
      with: {},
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
    expect(runner.enqueueStepTrial).toHaveBeenCalledWith(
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
      uses: 'machine.start',
      with: {},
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
    expect(runner.enqueueStepTrial).toHaveBeenCalledWith(
      'owner',
      expect.anything(),
      {
        targetKind: 'container-workspace',
        targetHostId: 'container-workspaces',
        targetDeviceId: 'workspace',
      },
    );
  });

  it.each([
    ['no machine', {}],
    ['a container', { target: { kind: 'container', name: 'web' } }],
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
        uses: 'machine.start',
        with: {},
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(runner.enqueueStepTrial).not.toHaveBeenCalled();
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
        uses: 'android.nope',
        with: {},
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(runner.enqueueStepTrial).not.toHaveBeenCalled();
  });
});
