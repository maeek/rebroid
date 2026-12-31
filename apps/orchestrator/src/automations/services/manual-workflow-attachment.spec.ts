import { it, expect, vi } from 'vitest';
import { storedDefinitionJson } from '../testing/stored-definition-json';
import { Test } from '@nestjs/testing';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';
import { AutomationRunRequestsService } from './automation-run-requests.service';

it('binds a manual external run to the verified attachment at queue admission', async () => {
  const enqueue = vi.fn().mockResolvedValue({});
  const module = await Test.createTestingModule({
    providers: [
      AutomationRunRequestsService,
      { provide: AutomationRunnerService, useValue: { enqueue } },
      { provide: AutomationsDtoMapper, useValue: { run: () => ({}) } },
      {
        provide: AutomationsQueryService,
        useValue: { getEntity: () => ({ id: 'workflow' }) },
      },
      {
        provide: AutomationTargetApplicationService,
        useValue: {
          assertOwnerAccess: () => ({
            attachment: { id: 'current', connectsForRuns: false },
          }),
        },
      },
    ],
  })
    .useMocker(() => ({}))
    .compile();
  try {
    const service = module.get(AutomationRunRequestsService);
    const run = (attachmentId?: string) =>
      service.run('owner', 'workflow', {
        ownerUserId: 'owner',
        targetDeviceId: 'phone',
        attachmentId,
      });
    for (const id of [undefined, 'old'])
      await expect(run(id)).rejects.toThrow('verified device attachment');
    await expect(
      service.runFromApi('workflow', {
        ownerUserId: 'owner',
        targetDeviceId: 'phone',
        apiTokenId: 'token',
      }),
    ).rejects.toThrow('Connect and verify this device');
    expect(enqueue).not.toHaveBeenCalled();
    await run('current');
    expect(enqueue).toHaveBeenCalledWith(
      { id: 'workflow' },
      expect.anything(),
      expect.objectContaining({ targetAttachmentId: 'current' }),
    );
  } finally {
    await module.close();
  }
});

it('checks the input revision for new viewer and API runs and preserves accepted API receipts', async () => {
  const snapshot = {
    id: 'workflow',
    inputRevision: 3,
    definitionJson: storedDefinitionJson(),
  };
  const enqueue = vi.fn().mockResolvedValue({});
  const module = await Test.createTestingModule({
    providers: [
      AutomationRunRequestsService,
      { provide: AutomationRunnerService, useValue: { enqueue } },
      {
        provide: AutomationRunsRepository,
        useValue: { readApiReceipt: () => 'prior-run' },
      },
      { provide: AutomationsDtoMapper, useValue: { run: () => ({}) } },
      {
        provide: AutomationsQueryService,
        useValue: { getEntity: () => snapshot },
      },
      {
        provide: AutomationTargetApplicationService,
        useValue: { assertOwnerAccess: () => ({}) },
      },
    ],
  })
    .useMocker(() => ({}))
    .compile();
  try {
    const service = module.get(AutomationRunRequestsService);
    const input = {
      ownerUserId: 'owner',
      targetDeviceId: 'app',
      inputs: { key: 'fixture' },
    };
    for (const inputRevision of [2, undefined]) {
      await expect(
        service.run('owner', 'workflow', { ...input, inputRevision }),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'workflow_inputs_changed' },
      });
    }
    expect(enqueue).not.toHaveBeenCalled();
    await service.run('owner', 'workflow', { ...input, inputRevision: 3 });
    expect(enqueue).toHaveBeenCalledWith(
      snapshot,
      'manual',
      expect.objectContaining({ inputs: input.inputs }),
    );
    const apiInput = { ...input, apiTokenId: 'token' };
    for (const inputRevision of [2, undefined]) {
      await expect(
        service.runFromApi('workflow', { ...apiInput, inputRevision }),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'workflow_inputs_changed' },
      });
    }
    expect(enqueue).toHaveBeenCalledTimes(1);
    await service.runFromApi('workflow', { ...apiInput, inputRevision: 3 });
    expect(enqueue).toHaveBeenCalledWith(
      snapshot,
      'api',
      expect.objectContaining({ inputs: input.inputs }),
    );
    for (const inputs of [undefined, {}]) {
      await service.runFromApi('workflow', { ...apiInput, inputs });
    }
    await expect(
      service.runFromApi('workflow', {
        ...apiInput,
        deliveryKey: 'key',
        requestDigest: 'digest',
        inputRevision: 2,
      }),
    ).resolves.toEqual({ id: 'prior-run' });
    expect(enqueue).toHaveBeenCalledTimes(4);
  } finally {
    await module.close();
  }
});

it('refuses the machine of the workflow as an input of any run', async () => {
  const enqueue = vi.fn();
  const module = await Test.createTestingModule({
    providers: [
      AutomationRunRequestsService,
      { provide: AutomationRunnerService, useValue: { enqueue } },
      {
        provide: AutomationsQueryService,
        useValue: {
          getEntity: () => ({
            id: 'workflow',
            definitionJson: storedDefinitionJson(),
          }),
        },
      },
      {
        provide: AutomationDefinitionService,
        useValue: {
          parseYaml: () =>
            JSON.parse(
              storedDefinitionJson({
                spec: { inputs: [{ key: 'phone', type: 'android' }] },
              }),
            ) as unknown,
        },
      },
    ],
  })
    .useMocker(() => ({}))
    .compile();
  try {
    const service = module.get(AutomationRunRequestsService);
    const request = (key: string) => ({
      ownerUserId: 'owner',
      targetDeviceId: 'app',
      inputs: { [key]: 'app' },
    });
    const message = 'Send it as target or targetDeviceId, not in inputs.';
    // It is said before the missing revision of the inputs.
    await expect(
      service.run('owner', 'workflow', request('machine')),
    ).rejects.toThrow(`"machine" is the machine of the run. ${message}`);
    await expect(
      service.run('owner', 'workflow', {
        ...request('phone'),
        draftYaml: 'draft',
      }),
    ).rejects.toThrow(`"phone" is the machine of the run. ${message}`);
    await expect(
      service.runFromApi('workflow', {
        ...request('machine'),
        apiTokenId: 'token',
      }),
    ).rejects.toThrow(message);
    expect(enqueue).not.toHaveBeenCalled();
  } finally {
    await module.close();
  }
});
