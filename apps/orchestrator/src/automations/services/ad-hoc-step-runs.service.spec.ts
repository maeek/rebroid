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
