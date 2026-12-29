import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { WorkflowTarget } from '../../workflow-targets/contracts/workflow-targets.port';
import { AutomationRunHistoryService } from './automation-run-history.service';

const uuid = 'a0000000-0000-4000-8000-000000000001';

const setup = () => {
  const runs = {
    listApplicationWorkflows: jest
      .fn()
      .mockResolvedValue({ items: [], total: 0 }),
    findApplicationWorkflow: jest.fn().mockResolvedValue(null),
  };
  const find = jest.fn(async (target: WorkflowTarget, ownerUserId: string) => {
    if (ownerUserId !== 'owner') throw new NotFoundException('Not found.');
    return target;
  });
  const providerOf = jest.fn((kind: string) => ({ kind, find }));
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
