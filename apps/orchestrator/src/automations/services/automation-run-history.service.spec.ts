import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { WorkflowTarget } from '../../workflow-targets/contracts/workflow-targets.port';
import { AutomationRunHistoryService } from './automation-run-history.service';

const uuid = 'a0000000-0000-4000-8000-000000000001';

const setup = () => {
  const runs = {
    listApplicationWorkflows: vi
      .fn()
      .mockResolvedValue({ items: [], total: 0 }),
    findApplicationWorkflow: vi.fn().mockResolvedValue(null),
  };
  const find = vi.fn(async (target: WorkflowTarget, ownerUserId: string) => {
    if (ownerUserId !== 'owner') throw new NotFoundException('Not found.');
    return target;
  });
  const providerOf = vi.fn((kind: string) => ({ kind, find }));
  const service = new AutomationRunHistoryService(
    runs as never,
    {} as never,
    {} as never,
    { providerOf } as never,
    {} as never,
    {} as never,
  );
  return { service, runs, find };
};

it.each([
  {
    scope: { targetDeviceId: 'phone' },
    target: { kind: 'device', id: 'phone' },
    columns: { targetHostId: '', targetDeviceId: 'phone' },
  },
  {
    scope: { targetDeviceId: uuid.toUpperCase(), targetHostId: 'lab' },
    target: { kind: 'virtual-machine', hostId: 'lab', uuid },
    columns: { targetHostId: 'lab', targetDeviceId: uuid },
  },
  {
    scope: {
      targetDeviceId: uuid.toUpperCase(),
      targetHostId: 'container-workspaces',
    },
    target: { kind: 'container-workspace', id: uuid },
    columns: { targetHostId: 'container-workspaces', targetDeviceId: uuid },
  },
])(
  'asks the provider of a $target.kind who owns it',
  async ({ scope, target, columns }) => {
    const { service, runs, find } = setup();
    await service.listApplicationWorkflowRuns({
      ownerUserId: 'owner',
      ...scope,
    });
    expect(find).toHaveBeenCalledWith(target, 'owner');
    expect(runs.listApplicationWorkflows).toHaveBeenCalledWith(
      'owner',
      expect.objectContaining(columns),
      0,
      25,
      '',
      undefined,
    );
  },
);

it('reads no run of a machine that the account does not own', async () => {
  const { service, runs } = setup();
  const scope = {
    ownerUserId: 'somebody',
    targetDeviceId: uuid,
    targetHostId: 'lab',
  };
  await expect(
    service.listApplicationWorkflowRuns(scope),
  ).rejects.toBeInstanceOf(NotFoundException);
  await expect(
    service.getApplicationWorkflowRun(scope, 'run'),
  ).rejects.toBeInstanceOf(NotFoundException);
  expect(runs.listApplicationWorkflows).not.toHaveBeenCalled();
  expect(runs.findApplicationWorkflow).not.toHaveBeenCalled();
});

it('refuses a virtual machine without a valid UUID', async () => {
  const { service, find } = setup();
  await expect(
    service.listApplicationWorkflowRuns({
      ownerUserId: 'owner',
      targetDeviceId: 'phone',
      targetHostId: 'lab',
    }),
  ).rejects.toBeInstanceOf(BadRequestException);
  expect(find).not.toHaveBeenCalled();
});

describe('the machines in a run', () => {
  const run = (over: object) => ({
    id: 'run',
    ownerUserId: 'owner',
    automationId: 'workflow',
    apiTokenId: null,
    targetKind: 'managed',
    targetDeviceId: 'phone',
    targetHostId: '',
    targetAttachmentId: null,
    ...over,
  });
  const listing = (rows: object[], showNames = true) => {
    const listActive = vi.fn().mockResolvedValue(rows);
    const service = new AutomationRunHistoryService(
      { listActive } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isEnabled: () => showNames } as never,
    );
    return { service, listActive };
  };

  it('tells an administrator that the machine of another account is busy, and nothing about its run', async () => {
    const { service, listActive } = listing([
      {
        run: run({
          ownerUserId: 'somebody',
          targetKind: 'virtual-machine',
          targetDeviceId: uuid,
          targetHostId: 'lab',
        }),
        workflowName: 'Secret plan',
      },
      { run: run({}), workflowName: 'Release' },
    ]);
    await expect(
      service.listBusyMachines({ ownerUserId: 'owner', scope: 'all' }),
    ).resolves.toEqual([
      {
        targetKind: 'virtual-machine',
        targetHostId: 'lab',
        targetDeviceId: uuid,
        run: null,
      },
      {
        targetKind: 'managed',
        targetDeviceId: 'phone',
        run: {
          id: 'run',
          automationId: 'workflow',
          workflowName: 'Release',
          driver: 'workflow',
        },
      },
    ]);
    expect(listActive).toHaveBeenCalledWith(undefined, 'all');
  });

  it('asks for the runs of one account only, without names while workflows are off', async () => {
    const { service, listActive } = listing(
      [{ run: run({}), workflowName: 'Release' }],
      false,
    );
    const [machine] = await service.listBusyMachines({
      ownerUserId: 'owner',
      scope: 'owner',
    });
    expect(machine.run?.workflowName).toBeNull();
    expect(listActive).toHaveBeenCalledWith('owner', 'all');
  });

  it.each([
    ['ephemeral-step-1', 'token', 'assistant'],
    ['ephemeral-step-1', null, 'workflow'],
    ['ephemeral-ai-chat', null, 'ai-agent'],
    ['workflow', 'token', 'workflow'],
  ])('says who drives the run %s with token %s', async (id, token, driver) => {
    const { service } = listing([
      { run: run({ automationId: id, apiTokenId: token }), workflowName: null },
    ]);
    const [machine] = await service.listBusyMachines({
      ownerUserId: 'owner',
      scope: 'owner',
    });
    expect(machine.run?.driver).toBe(driver);
  });
});
